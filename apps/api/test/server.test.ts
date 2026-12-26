import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { buildServer } from '../src/server.js'
import { IncidentStore } from '../src/store.js'
import type { Incident } from '../src/types.js'
import { fakeGateway, fakeTool, parseSse, scriptedClient } from './helpers.js'

async function testApp(options: Parameters<typeof fakeGateway>[0] = {}, responses = ['{"final_answer": "looks fine"}']) {
  const store = await IncidentStore.load()
  const points = [{ service: 'payment-api', tick: 1, cpu: 30, latencyMs: 80, errorRate: 0.01 }]
  const app = buildServer({
    store,
    getHistory: () => points,
    gateway: fakeGateway(options),
    createChatClient: () => scriptedClient(responses),
  })
  return { app, store }
}

async function seedIncident(store: IncidentStore, patch: Partial<Incident> = {}): Promise<Incident> {
  const incident: Incident = { id: randomUUID(), service: 'payment-api', openedAtTick: 1, status: 'open', peakScore: 0.7, traceIds: [], ...patch }
  await store.addIncident(incident)
  return incident
}

test('GET /health', async () => {
  const { app } = await testApp()
  const res = await app.inject({ method: 'GET', url: '/health' })
  assert.equal(res.statusCode, 200)
  assert.deepEqual(res.json(), { ok: true })
})

test('GET /incidents/:id reflects the request Origin for CORS even though the SSE head bypasses the normal reply pipeline', async () => {
  const { app, store } = await testApp()
  const incident = await seedIncident(store)
  const res = await app.inject({
    method: 'POST',
    url: `/incidents/${incident.id}/investigate`,
    headers: { origin: 'https://example.com' },
    payload: {},
  })
  assert.equal(res.headers['access-control-allow-origin'], 'https://example.com')
})

test('GET /incidents/:id 404s for an unknown id', async () => {
  const { app } = await testApp()
  const res = await app.inject({ method: 'GET', url: '/incidents/nope' })
  assert.equal(res.statusCode, 404)
})

test('GET /metrics/:service returns the injected history, GET /metrics/unknown 400s', async () => {
  const { app } = await testApp()
  const ok = await app.inject({ method: 'GET', url: '/metrics/payment-api' })
  assert.equal(ok.statusCode, 200)
  assert.equal((ok.json() as { points: unknown[] }).points.length, 1)

  const bad = await app.inject({ method: 'GET', url: '/metrics/not-a-service' })
  assert.equal(bad.statusCode, 400)
})

test('POST /incidents/:id/investigate streams steps, persists the trace, and links it to the incident', async () => {
  const { app, store } = await testApp(
    { tools: [fakeTool('get_metric_history', async () => 'flat')] },
    ['{"tool": "get_metric_history", "params": {"service": "payment-api"}}', '{"final_answer": "cpu looks normal, no action needed"}'],
  )
  const incident = await seedIncident(store)

  const res = await app.inject({ method: 'POST', url: `/incidents/${incident.id}/investigate`, payload: {} })
  assert.equal(res.statusCode, 200)

  const events = parseSse(res.body)
  assert.ok(events.some((e) => e.event === 'step' && (e.data as { type: string }).type === 'tool_call'))
  const done = events.find((e) => e.event === 'done')!
  const traceId = (done.data as { traceId: string }).traceId

  const trace = store.getTrace(traceId)
  assert.equal(trace?.finalAnswer, 'cpu looks normal, no action needed')
  const updated = store.getIncident(incident.id)!
  assert.deepEqual(updated.traceIds, [traceId])
  assert.equal(updated.status, 'investigating')
})

test('a trace surfaces pendingApproval when the agent proposed a remediation without confirm', async () => {
  const { app, store } = await testApp(
    { tools: [fakeTool('restart_service', async () => ({ applied: false, message: 'would restart' }))] },
    ['{"tool": "restart_service", "params": {"service": "payment-api"}}', '{"final_answer": "recommend restarting payment-api"}'],
  )
  const incident = await seedIncident(store)

  const res = await app.inject({ method: 'POST', url: `/incidents/${incident.id}/investigate`, payload: {} })
  const done = parseSse(res.body).find((e) => e.event === 'done')!
  const pendingApproval = (done.data as { pendingApproval?: { tool: string } }).pendingApproval
  assert.equal(pendingApproval?.tool, 'restart_service')
})

test('POST /incidents/:id/actions/approve calls the gateway and records the remediation on the incident', async () => {
  const { app, store } = await testApp({ matchedScenario: true })
  const incident = await seedIncident(store)

  const res = await app.inject({
    method: 'POST',
    url: `/incidents/${incident.id}/actions/approve`,
    payload: { tool: 'scale_service', params: { replicas: 4 } },
  })
  assert.equal(res.statusCode, 200)
  assert.deepEqual(res.json(), { applied: true, message: 'applied scale_service on payment-api', matchedScenario: true })

  const updated = store.getIncident(incident.id)!
  assert.equal(updated.remediation?.action, 'scale')
  assert.equal(updated.remediation?.matched, true)
})

test('POST /incidents/:id/actions/approve rejects an unknown tool', async () => {
  const { app, store } = await testApp()
  const incident = await seedIncident(store)
  const res = await app.inject({ method: 'POST', url: `/incidents/${incident.id}/actions/approve`, payload: { tool: 'delete_everything' } })
  assert.equal(res.statusCode, 400)
})

test('GET /metrics/summary aggregates incident status and remediation accuracy', async () => {
  const { app, store } = await testApp()
  await seedIncident(store, { status: 'resolved' })
  await seedIncident(store, { status: 'open' })
  await seedIncident(store, { status: 'resolved', remediation: { action: 'restart', appliedAtTick: 1, matched: true } })
  await seedIncident(store, { status: 'resolved', remediation: { action: 'scale', appliedAtTick: 1, matched: false } })

  const res = await app.inject({ method: 'GET', url: '/metrics/summary' })
  const summary = res.json() as { incidentCount: number; openCount: number; resolvedCount: number; remediationAccuracy: number }
  assert.equal(summary.incidentCount, 4)
  assert.equal(summary.openCount, 1)
  assert.equal(summary.resolvedCount, 3)
  assert.equal(summary.remediationAccuracy, 0.5)
})
