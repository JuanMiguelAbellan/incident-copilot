import Fastify, { type FastifyInstance } from 'fastify'
import cors from '@fastify/cors'
import type { ChatClient } from 'react-agent-loop'
import type { ServiceName } from 'anomaly-detector'
import { investigate } from './agentRunner.js'
import type { IncidentStore } from './store.js'
import type { RemediationGateway } from './worldGateway.js'

export interface ServerDeps {
  store: IncidentStore
  /** Live history for charting, injected so tests can supply a fixed buffer instead of a real feed. */
  getHistory: (service: ServiceName, lastN?: number) => unknown[]
  gateway: RemediationGateway
  createChatClient: (model: string, ollamaHost?: string) => ChatClient
  defaultModel?: string
}

function sseWrite(reply: { raw: { write: (chunk: string) => void } }, event: string, data: unknown): void {
  reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
}

/** Writing the SSE response head through `reply.raw` bypasses Fastify's normal header pipeline —
 * including the headers @fastify/cors queues via `reply.header()` — a bug found the hard way while
 * building agent-control-tower, so it's handled here from the start: set the CORS header by hand,
 * reflecting the request's own Origin the same way `cors: { origin: true }` would have. */
function sseHeaders(request: { headers: { origin?: string } }): Record<string, string> {
  return {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
    'access-control-allow-origin': request.headers.origin ?? '*',
    vary: 'Origin',
  }
}

const SERVICE_NAMES = ['payment-api', 'checkout-web', 'inventory-sync']
function isServiceName(s: string): s is ServiceName {
  return SERVICE_NAMES.includes(s)
}

export function buildServer(deps: ServerDeps): FastifyInstance {
  const app = Fastify({ logger: false })
  const defaultModel = deps.defaultModel ?? 'qwen2.5:3b'

  // The web app and this API are deployed on separate origins, and the demo has no auth/cookies to protect.
  app.register(cors, { origin: true })

  app.get('/health', async () => ({ ok: true }))

  app.get<{ Querystring: { limit?: string } }>('/incidents', async (request) => {
    const limit = Number(request.query.limit ?? 50)
    return { incidents: deps.store.listIncidents(Number.isFinite(limit) ? limit : 50) }
  })

  app.get<{ Params: { id: string } }>('/incidents/:id', async (request, reply) => {
    const incident = deps.store.getIncident(request.params.id)
    if (!incident) {
      reply.code(404)
      return { error: `no incident with id "${request.params.id}"` }
    }
    return incident
  })

  app.get<{ Params: { service: string }; Querystring: { lastN?: string } }>('/metrics/:service', async (request, reply) => {
    const { service } = request.params
    if (!isServiceName(service)) {
      reply.code(400)
      return { error: `unknown service "${service}"` }
    }
    const lastN = Number(request.query.lastN ?? 60)
    return { service, points: deps.getHistory(service, Number.isFinite(lastN) ? lastN : 60) }
  })

  app.get('/metrics/summary', async () => {
    const incidents = deps.store.listIncidents(200)
    const resolved = incidents.filter((i) => i.status === 'resolved')
    const withRemediation = incidents.filter((i) => i.remediation)
    const matched = withRemediation.filter((i) => i.remediation!.matched)
    return {
      incidentCount: incidents.length,
      openCount: incidents.filter((i) => i.status !== 'resolved').length,
      resolvedCount: resolved.length,
      remediationsApplied: withRemediation.length,
      remediationAccuracy: withRemediation.length ? matched.length / withRemediation.length : null,
    }
  })

  app.post<{ Params: { id: string }; Body: { model?: string; ollamaHost?: string } }>('/incidents/:id/investigate', async (request, reply) => {
    const incident = deps.store.getIncident(request.params.id)
    if (!incident) {
      reply.code(404)
      return { error: `no incident with id "${request.params.id}"` }
    }
    const { model = defaultModel, ollamaHost } = request.body ?? {}

    reply.raw.writeHead(200, sseHeaders(request))

    let remediation: Awaited<ReturnType<RemediationGateway['startInvestigation']>> | undefined
    try {
      remediation = await deps.gateway.startInvestigation(incident.service)
      const client = deps.createChatClient(model, ollamaHost)
      const trace = await investigate({
        incidentId: incident.id,
        service: incident.service,
        model,
        tools: remediation.tools,
        client,
        onStep: (step) => sseWrite(reply, 'step', step),
      })
      await deps.store.addTrace(trace)
      await deps.store.updateIncident(incident.id, {
        traceIds: [...incident.traceIds, trace.id],
        status: incident.status === 'open' ? 'investigating' : incident.status,
      })
      sseWrite(reply, 'done', { traceId: trace.id, pendingApproval: trace.pendingApproval })
    } catch (e) {
      sseWrite(reply, 'error', { message: e instanceof Error ? e.message : String(e) })
    } finally {
      await remediation?.close()
      reply.raw.end()
    }
  })

  app.post<{ Params: { id: string }; Body: { tool: 'restart_service' | 'scale_service'; params?: Record<string, unknown> } }>(
    '/incidents/:id/actions/approve',
    async (request, reply) => {
      const incident = deps.store.getIncident(request.params.id)
      if (!incident) {
        reply.code(404)
        return { error: `no incident with id "${request.params.id}"` }
      }
      const { tool, params = {} } = request.body ?? ({} as { tool?: string })
      if (tool !== 'restart_service' && tool !== 'scale_service') {
        reply.code(400)
        return { error: '"tool" must be "restart_service" or "scale_service"' }
      }

      const result = await deps.gateway.applyConfirmed(incident.service, tool, params)
      await deps.store.updateIncident(incident.id, {
        remediation: { action: tool === 'restart_service' ? 'restart' : 'scale', appliedAtTick: 0, replicas: params.replicas as number | undefined, matched: result.matchedScenario },
      })
      return result
    },
  )

  app.get<{ Querystring: { limit?: string } }>('/traces', async (request) => {
    const limit = Number(request.query.limit ?? 50)
    return { traces: deps.store.listTraces(Number.isFinite(limit) ? limit : 50) }
  })

  app.get<{ Params: { id: string } }>('/traces/:id', async (request, reply) => {
    const trace = deps.store.getTrace(request.params.id)
    if (!trace) {
      reply.code(404)
      return { error: `no trace with id "${request.params.id}"` }
    }
    return trace
  })

  return app
}
