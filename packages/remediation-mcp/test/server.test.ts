import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { WorldStore } from '../src/store.js'
import { VERSION } from '../src/server.js'
import { connectedClient, point, textOf } from './helpers.js'

type Structured = Record<string, any>

test('advertises all six tools, with the destructive ones annotated and confirm-gated', async () => {
  const { client, close } = await connectedClient()
  const { tools } = await client.listTools()
  assert.deepEqual(
    tools.map((t) => t.name).sort(),
    ['get_metric_history', 'get_recent_logs', 'list_actions', 'list_services', 'restart_service', 'scale_service'],
  )
  const byName = new Map(tools.map((t) => [t.name, t]))
  assert.equal(byName.get('restart_service')!.annotations?.destructiveHint, true)
  assert.equal(byName.get('scale_service')!.annotations?.destructiveHint, true)
  assert.equal(byName.get('get_metric_history')!.annotations?.readOnlyHint, true)
  await close()
})

test('server version matches package.json', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(VERSION, pkg.version)
})

test('get_metric_history on an unknown service is an error, not an empty success', async () => {
  const { client, close } = await connectedClient()
  const r = await client.callTool({ name: 'get_metric_history', arguments: { service: 'nope' } })
  assert.equal(r.isError, true)
  await close()
})

test('get_recent_logs synthesizes one line per point', async () => {
  const store = await WorldStore.load()
  await store.setMetricsSnapshot('payment-api', [point('payment-api', 1), point('payment-api', 2, { cpu: 90 })])
  const { client, close } = await connectedClient(store)
  const r = await client.callTool({ name: 'get_recent_logs', arguments: { service: 'payment-api', lines: 5 } })
  const lines = (r.structuredContent as Structured).lines as string[]
  assert.equal(lines.length, 2)
  assert.match(lines[1]!, /WARN/)
  await close()
})

test('restart_service without confirm reports what it would do and changes nothing', async () => {
  const store = await WorldStore.load()
  await store.setMetricsSnapshot('payment-api', [point('payment-api', 1)])
  const { client, close } = await connectedClient(store)

  const dryRun = await client.callTool({ name: 'restart_service', arguments: { service: 'payment-api' } })
  assert.equal((dryRun.structuredContent as Structured).applied, false)
  assert.match(textOf(dryRun), /confirm: true/)
  assert.equal(store.listRemediations().length, 0)
  await close()
})

test('restart_service with confirm applies and is recorded as a remediation', async () => {
  const store = await WorldStore.load()
  await store.setMetricsSnapshot('payment-api', [point('payment-api', 7)])
  const { client, close } = await connectedClient(store)

  const applied = await client.callTool({ name: 'restart_service', arguments: { service: 'payment-api', confirm: true } })
  assert.equal((applied.structuredContent as Structured).applied, true)
  assert.deepEqual(store.listRemediations(), [{ service: 'payment-api', action: 'restart', tick: 7 }])
  await close()
})

test('scale_service with an out-of-range replica count is an error even with confirm', async () => {
  const { client, close } = await connectedClient()
  const r = await client.callTool({ name: 'scale_service', arguments: { service: 'payment-api', replicas: 20, confirm: true } })
  assert.equal(r.isError, true)
  await close()
})

test('list_actions records both the dry run and the confirmed call, most recent first', async () => {
  const store = await WorldStore.load()
  const { client, close } = await connectedClient(store)
  await client.callTool({ name: 'restart_service', arguments: { service: 'payment-api' } })
  await client.callTool({ name: 'restart_service', arguments: { service: 'payment-api', confirm: true } })

  const r = await client.callTool({ name: 'list_actions', arguments: {} })
  const actions = (r.structuredContent as Structured).actions as { applied: boolean }[]
  assert.equal(actions.length, 2)
  assert.equal(actions[0]!.applied, true)
  assert.equal(actions[1]!.applied, false)
  await close()
})
