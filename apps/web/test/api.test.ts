import { describe, expect, it, vi } from 'vitest'
import { streamInvestigate, streamSse } from '../src/api'

function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      controller.close()
    },
  })
  return new Response(stream)
}

describe('streamSse', () => {
  it('parses event/data frames and routes done/error separately from other events', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(sseResponse(['event: step\ndata: {"n":1}\n\n', 'event: step\ndata: {"n":2}\n\n', 'event: done\ndata: {"ok":true}\n\n'])),
    )

    const events: unknown[] = []
    let done: unknown
    await streamSse('http://x/investigate', {}, { onEvent: (_e, d) => events.push(d), onDone: (d) => (done = d) })

    expect(events).toEqual([{ n: 1 }, { n: 2 }])
    expect(done).toEqual({ ok: true })
  })

  it('reassembles a frame split across two network chunks', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(sseResponse(['event: step\ndata: {"par', 't":1}\n\n', 'event: done\ndata: {}\n\n'])))

    const events: unknown[] = []
    await streamSse('http://x/investigate', {}, { onEvent: (_e, d) => events.push(d) })
    expect(events).toEqual([{ part: 1 }])
  })

  it('routes an "error" event to onError, not onEvent', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(sseResponse(['event: error\ndata: {"message":"boom"}\n\n'])))

    const events: unknown[] = []
    let errorMessage: string | undefined
    await streamSse('http://x/investigate', {}, { onEvent: (_e, d) => events.push(d), onError: (m) => (errorMessage = m) })

    expect(events).toEqual([])
    expect(errorMessage).toBe('boom')
  })
})

describe('streamInvestigate', () => {
  it('only forwards "step" events, and reports pendingApproval on done', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        sseResponse([
          'event: step\ndata: {"type":"tool_call","tool":"restart_service"}\n\n',
          'event: done\ndata: {"traceId":"abc","pendingApproval":{"tool":"restart_service","params":{}}}\n\n',
        ]),
      ),
    )

    const steps: unknown[] = []
    let done: { traceId: string; pendingApproval?: unknown } | undefined
    await streamInvestigate('http://x', 'incident-1', {}, { onStep: (s) => steps.push(s), onDone: (d) => (done = d) })

    expect(steps).toEqual([{ type: 'tool_call', tool: 'restart_service' }])
    expect(done?.traceId).toBe('abc')
    expect(done?.pendingApproval).toEqual({ tool: 'restart_service', params: {} })
  })
})
