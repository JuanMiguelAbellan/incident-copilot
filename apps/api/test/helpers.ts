import type { ChatClient, ChatMessage, Tool } from 'react-agent-loop'
import type { ServiceName } from 'anomaly-detector'
import type { RemediationGateway } from '../src/worldGateway.js'

export function fakeTool(name: string, run: (p: Record<string, unknown>) => Promise<unknown> = async () => 'ok'): Tool {
  return { name, description: 'test tool', parameters: '{}', run }
}

/** A scripted "model": each call returns the next canned response, in order. */
export function scriptedClient(responses: string[]): ChatClient {
  let i = 0
  return {
    async chat(_messages: ChatMessage[]) {
      const r = responses[Math.min(i, responses.length - 1)]
      i++
      return r!
    },
  }
}

export interface FakeGatewayOptions {
  tools?: Tool[]
  matchedScenario?: boolean
}

export function fakeGateway(options: FakeGatewayOptions = {}): RemediationGateway {
  const calls: { service: ServiceName; tool: string; params: Record<string, unknown> }[] = []
  const gateway: RemediationGateway & { calls: typeof calls } = {
    calls,
    async startInvestigation() {
      return { tools: options.tools ?? [], close: async () => {} }
    },
    async applyConfirmed(service, tool, params) {
      calls.push({ service, tool, params })
      return { applied: true, message: `applied ${tool} on ${service}`, matchedScenario: options.matchedScenario ?? true }
    },
  }
  return gateway
}

/** Parses a text/event-stream body (as returned by Fastify's inject()) into {event, data} pairs. */
export function parseSse(body: string): { event: string; data: unknown }[] {
  return body
    .split('\n\n')
    .filter((chunk) => chunk.trim())
    .map((chunk) => {
      const eventLine = chunk.split('\n').find((l) => l.startsWith('event: '))!
      const dataLine = chunk.split('\n').find((l) => l.startsWith('data: '))!
      return { event: eventLine.slice('event: '.length), data: JSON.parse(dataLine.slice('data: '.length)) }
    })
}
