import type { Incident, MetricPoint, MetricsSummary, Trace, TraceStep } from './types'

export interface SseHandlers {
  onEvent?: (event: string, data: unknown) => void
  onDone?: (data: unknown) => void
  onError?: (message: string) => void
}

/** Consumes a `text/event-stream` POST response by hand: the browser's native `EventSource` can only
 * do GET, and this needs a JSON body (model, Ollama host). */
export async function streamSse(url: string, body: unknown, handlers: SseHandlers): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.body) throw new Error('response has no body to stream')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    let boundary: number
    while ((boundary = buffer.indexOf('\n\n')) >= 0) {
      const chunk = buffer.slice(0, boundary)
      buffer = buffer.slice(boundary + 2)
      const eventLine = chunk.split('\n').find((l) => l.startsWith('event: '))
      const dataLine = chunk.split('\n').find((l) => l.startsWith('data: '))
      if (!eventLine || !dataLine) continue

      const event = eventLine.slice('event: '.length)
      const data = JSON.parse(dataLine.slice('data: '.length))
      if (event === 'done') handlers.onDone?.(data)
      else if (event === 'error') handlers.onError?.((data as { message: string }).message)
      else handlers.onEvent?.(event, data)
    }
  }
}

export interface InvestigateHandlers {
  onStep?: (step: TraceStep) => void
  onDone?: (data: { traceId: string; pendingApproval?: Trace['pendingApproval'] }) => void
  onError?: (message: string) => void
}

export function streamInvestigate(apiBase: string, incidentId: string, body: { model?: string; ollamaHost?: string }, handlers: InvestigateHandlers) {
  return streamSse(`${apiBase}/incidents/${incidentId}/investigate`, body, {
    onEvent: (event, data) => {
      if (event === 'step') handlers.onStep?.(data as TraceStep)
    },
    onDone: (data) => handlers.onDone?.(data as { traceId: string; pendingApproval?: Trace['pendingApproval'] }),
    onError: handlers.onError,
  })
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`)
  return (await res.json()) as T
}

export const fetchIncidents = (apiBase: string, limit = 50) => getJson<{ incidents: Incident[] }>(`${apiBase}/incidents?limit=${limit}`).then((r) => r.incidents)
export const fetchIncident = (apiBase: string, id: string) => getJson<Incident>(`${apiBase}/incidents/${id}`)
export const fetchTrace = (apiBase: string, id: string) => getJson<Trace>(`${apiBase}/traces/${id}`)
export const fetchMetricsSummary = (apiBase: string) => getJson<MetricsSummary>(`${apiBase}/metrics/summary`)
export const fetchMetricHistory = (apiBase: string, service: string, lastN = 60) =>
  getJson<{ service: string; points: MetricPoint[] }>(`${apiBase}/metrics/${service}?lastN=${lastN}`).then((r) => r.points)

export async function approveAction(
  apiBase: string,
  incidentId: string,
  tool: 'restart_service' | 'scale_service',
  params: Record<string, unknown>,
): Promise<{ applied: boolean; message: string; matchedScenario: boolean }> {
  const res = await fetch(`${apiBase}/incidents/${incidentId}/actions/approve`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tool, params }),
  })
  if (!res.ok) throw new Error(`approve -> HTTP ${res.status}`)
  return res.json()
}
