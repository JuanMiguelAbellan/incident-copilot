import { randomUUID } from 'node:crypto'
import { runReActAgent, type ChatClient, type Tool } from 'react-agent-loop'
import type { ServiceName } from 'anomaly-detector'
import type { PendingApproval, Trace, TraceStep } from './types.js'

export interface InvestigateOptions {
  incidentId: string
  service: ServiceName
  model: string
  tools: Tool[]
  client: ChatClient
  onStep?: (step: TraceStep) => void
}

const DESTRUCTIVE_TOOLS = new Set(['restart_service', 'scale_service'])

function findPendingApproval(steps: TraceStep[]): PendingApproval | undefined {
  for (let i = steps.length - 1; i >= 0; i--) {
    const result = steps[i]!
    if (result.type !== 'tool_result' || !result.tool || !DESTRUCTIVE_TOOLS.has(result.tool)) continue
    const applied = (result.result as { applied?: boolean } | undefined)?.applied
    if (applied !== false) continue
    const call = [...steps.slice(0, i)].reverse().find((s) => s.type === 'tool_call' && s.tool === result.tool)
    if (call) return { tool: result.tool as PendingApproval['tool'], params: call.params ?? {} }
  }
  return undefined
}

function question(service: ServiceName): string {
  return (
    `Incident on ${service}: an anomaly detector flagged unusual metrics. Use get_metric_history and get_recent_logs ` +
    `for ${service} to see what's actually happening, form a root-cause hypothesis, and recommend exactly one ` +
    `remediation (restart_service or scale_service). Call that tool to make the recommendation concrete — it will ` +
    `ask you to confirm, which is expected and correct: do not invent confirm: true yourself, a human reviews and ` +
    `approves it afterwards. End with a short final answer stating your diagnosis and which remediation you recommend.`
  )
}

/** Runs one investigation and builds a full Trace, same shape as agent-control-tower's runChat: every
 * tool call, its result or error, how long each took, and the final answer — plus, specific to this
 * app, whether the agent proposed (but didn't execute) a destructive remediation, for the dashboard
 * to surface as something a human needs to approve. */
export async function investigate(options: InvestigateOptions): Promise<Trace> {
  const { incidentId, service, model, tools, client, onStep } = options
  const startedAt = new Date()
  const steps: TraceStep[] = []
  let toolCallCount = 0
  let lastCallStartedAt = 0

  const record = (step: TraceStep) => {
    steps.push(step)
    onStep?.(step)
  }

  const finalAnswer = await runReActAgent(question(service), tools, client, {
    onStep: (step) => {
      const ts = new Date().toISOString()
      if (step.type === 'tool_call') {
        toolCallCount++
        lastCallStartedAt = Date.now()
        record({ ts, type: 'tool_call', tool: step.tool, params: step.params })
      } else if (step.type === 'tool_result') {
        record({ ts, type: 'tool_result', tool: step.tool, result: step.result, elapsedMs: Date.now() - lastCallStartedAt })
      } else if (step.type === 'tool_error') {
        record({ ts, type: 'tool_error', tool: step.tool, error: step.error, elapsedMs: Date.now() - lastCallStartedAt })
      }
    },
  })

  const finishedAt = new Date()
  record({ ts: finishedAt.toISOString(), type: 'final_answer', text: finalAnswer })

  return {
    id: randomUUID(),
    incidentId,
    question: question(service),
    model,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    totalElapsedMs: finishedAt.getTime() - startedAt.getTime(),
    toolCallCount,
    finalAnswer,
    steps,
    pendingApproval: findPendingApproval(steps),
  }
}
