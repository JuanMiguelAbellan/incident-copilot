import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { SERVICES } from 'anomaly-detector'
import { logLinesFor } from './logLines.js'
import { WorldStore } from './store.js'

export const VERSION = '0.1.0'

const READ_ONLY = { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false } as const
const DESTRUCTIVE = { readOnlyHint: false, idempotentHint: false, destructiveHint: true, openWorldHint: false } as const

function textResult(text: string, structuredContent?: Record<string, unknown>) {
  return { content: [{ type: 'text' as const, text }], ...(structuredContent ? { structuredContent } : {}) }
}

function errorResult(message: string) {
  return { isError: true as const, content: [{ type: 'text' as const, text: message }] }
}

const serviceEnum = z.enum(SERVICES as [string, ...string[]]).describe(`One of: ${SERVICES.join(', ')}`)

const metricPointSchema = z.object({
  service: z.string(),
  tick: z.number(),
  cpu: z.number(),
  latencyMs: z.number(),
  errorRate: z.number(),
})

/** MCP server over a simulated fleet of services. Everything here is read-only except
 * restart_service and scale_service, which refuse to act without confirm: true — and even confirmed,
 * only fix the class of incident they actually address: restart clears a stuck process, scale adds
 * capacity. Applying the wrong one to a given incident is a diagnosis mistake this server lets
 * happen, on purpose, because catching that mistake is the point of the agent doing real diagnosis
 * first (get_metric_history, get_recent_logs) instead of guessing. */
export function createServer(store: WorldStore): McpServer {
  const server = new McpServer(
    { name: 'remediation-mcp', version: VERSION },
    {
      instructions:
        'A simulated service fleet. get_metric_history, get_recent_logs, list_services and list_actions need no ' +
        'confirmation. restart_service and scale_service are destructive and require confirm: true, or they explain ' +
        'what they would do and ask you to resend with confirm: true. Diagnose from the metrics and logs before ' +
        'picking one: restart_service fixes a stuck process or bad deploy, scale_service fixes a capacity problem — ' +
        'applying the wrong one does not help, and the metrics will show that it didn\'t.',
    },
  )

  server.registerTool(
    'get_metric_history',
    {
      title: 'Get metric history',
      description: 'Recent cpu/latency/error-rate points for one service, oldest first.',
      inputSchema: { service: serviceEnum, lastN: z.number().int().min(1).max(200).default(20) },
      outputSchema: { points: z.array(metricPointSchema) },
      annotations: { title: 'Get metric history', ...READ_ONLY },
    },
    async ({ service, lastN }) => {
      try {
        const points = store.getMetricHistory(service, lastN)
        const summary = points.length
          ? `${points.length} point(s) for ${service}, tick ${points[0]!.tick}-${points[points.length - 1]!.tick}`
          : `no metric history yet for ${service}`
        return textResult(summary, { points })
      } catch (e) {
        return errorResult((e as Error).message)
      }
    },
  )

  server.registerTool(
    'get_recent_logs',
    {
      title: 'Get recent logs',
      description: 'Synthesized recent log lines for one service — symptoms observed, not a diagnosis.',
      inputSchema: { service: serviceEnum, lines: z.number().int().min(1).max(100).default(10) },
      outputSchema: { lines: z.array(z.string()) },
      annotations: { title: 'Get recent logs', ...READ_ONLY },
    },
    async ({ service, lines }) => {
      try {
        const points = store.getMetricHistory(service, lines)
        const logLines = points.flatMap(logLinesFor).slice(-lines)
        return textResult(logLines.length ? logLines.join('\n') : `no logs yet for ${service}`, { lines: logLines })
      } catch (e) {
        return errorResult((e as Error).message)
      }
    },
  )

  server.registerTool(
    'list_services',
    {
      title: 'List services',
      description: 'Every service in the fleet and its current replica count.',
      inputSchema: {},
      outputSchema: { services: z.array(z.object({ service: z.string(), replicas: z.number() })) },
      annotations: { title: 'List services', ...READ_ONLY },
    },
    async () => {
      const services = store.listServices()
      return textResult(services.map((s) => `${s.service}: ${s.replicas} replica(s)`).join('\n'), { services })
    },
  )

  server.registerTool(
    'restart_service',
    {
      title: 'Restart a service',
      description:
        'Restart a service, clearing a stuck process or a bad deploy. Briefly drops in-flight requests. ' +
        'Requires confirm: true, or it explains what it would do and asks you to resend with confirm: true. ' +
        'Does not help a pure capacity problem.',
      inputSchema: { service: serviceEnum, confirm: z.boolean().default(false) },
      outputSchema: { applied: z.boolean(), message: z.string() },
      annotations: { title: 'Restart a service', ...DESTRUCTIVE },
    },
    async ({ service, confirm }) => {
      try {
        const result = await store.restartService(service, confirm)
        return textResult(result.message, result)
      } catch (e) {
        return errorResult((e as Error).message)
      }
    },
  )

  server.registerTool(
    'scale_service',
    {
      title: 'Scale a service',
      description:
        'Change a service\'s replica count, adding capacity under real load. ' +
        'Requires confirm: true, or it explains what it would do and asks you to resend with confirm: true. ' +
        'Does not help a stuck process or a bad deploy.',
      inputSchema: { service: serviceEnum, replicas: z.number().int().min(1).max(10), confirm: z.boolean().default(false) },
      outputSchema: { applied: z.boolean(), message: z.string() },
      annotations: { title: 'Scale a service', ...DESTRUCTIVE },
    },
    async ({ service, replicas, confirm }) => {
      try {
        const result = await store.scaleService(service, replicas, confirm)
        return textResult(result.message, result)
      } catch (e) {
        return errorResult((e as Error).message)
      }
    },
  )

  server.registerTool(
    'list_actions',
    {
      title: 'List recent actions',
      description: 'Audit log of every restart_service/scale_service call, confirmed or not, most recent first.',
      inputSchema: { limit: z.number().int().min(1).max(100).default(20) },
      outputSchema: {
        actions: z.array(
          z.object({ ts: z.string(), tool: z.string(), service: z.string(), confirm: z.boolean(), applied: z.boolean(), summary: z.string() }),
        ),
      },
      annotations: { title: 'List recent actions', ...READ_ONLY },
    },
    async ({ limit }) => {
      const actions = store.listActions(limit)
      return textResult(actions.length ? actions.map((a) => `${a.ts} ${a.tool}(${a.service}) applied=${a.applied}`).join('\n') : '(no actions yet)', {
        actions,
      })
    },
  )

  return server
}
