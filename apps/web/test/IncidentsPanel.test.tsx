import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import IncidentsPanel from '../src/components/IncidentsPanel'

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

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
}

const INCIDENT = { id: 'inc-1', service: 'payment-api', openedAtTick: 40, status: 'open', peakScore: 0.81, traceIds: [] }

describe('IncidentsPanel', () => {
  it('lists an incident, investigates it, and shows the recommended remediation pending approval', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.endsWith('/incidents')) return Promise.resolve(jsonResponse({ incidents: [INCIDENT] }))
        if (url.includes('/investigate')) {
          return Promise.resolve(
            sseResponse([
              'event: step\ndata: {"type":"tool_call","tool":"restart_service","params":{"service":"payment-api"}}\n\n',
              'event: step\ndata: {"type":"final_answer","text":"Recommend restarting payment-api."}\n\n',
              'event: done\ndata: {"traceId":"t1","pendingApproval":{"tool":"restart_service","params":{"service":"payment-api"}}}\n\n',
            ]),
          )
        }
        return Promise.resolve(jsonResponse({}))
      }),
    )

    render(<IncidentsPanel apiBase="http://x" model="m" ollamaHost="http://h" onSelectService={() => {}} />)

    await waitFor(() => expect(screen.getByText('payment-api')).toBeInTheDocument())
    fireEvent.click(screen.getByText('payment-api'))
    fireEvent.click(screen.getByText('Investigate'))

    await waitFor(() => expect(screen.getByText('Recommend restarting payment-api.')).toBeInTheDocument())
    expect(screen.getByText('Approve remediation')).toBeInTheDocument()
  })

  it('calls the approve endpoint with the proposed tool and params', async () => {
    const calls: { url: string; body?: string }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) => {
        calls.push({ url, body: init?.body as string | undefined })
        if (url.endsWith('/incidents')) return Promise.resolve(jsonResponse({ incidents: [INCIDENT] }))
        if (url.includes('/investigate')) {
          return Promise.resolve(
            sseResponse(['event: done\ndata: {"traceId":"t1","pendingApproval":{"tool":"scale_service","params":{"service":"payment-api","replicas":4}}}\n\n']),
          )
        }
        if (url.includes('/actions/approve')) return Promise.resolve(jsonResponse({ applied: true, message: 'scaled up', matchedScenario: true }))
        return Promise.resolve(jsonResponse({}))
      }),
    )

    render(<IncidentsPanel apiBase="http://x" model="m" ollamaHost="http://h" onSelectService={() => {}} />)
    await waitFor(() => expect(screen.getByText('payment-api')).toBeInTheDocument())
    fireEvent.click(screen.getByText('payment-api'))
    fireEvent.click(screen.getByText('Investigate'))
    await waitFor(() => expect(screen.getByText('Approve remediation')).toBeInTheDocument())
    fireEvent.click(screen.getByText('Approve remediation'))

    await waitFor(() => expect(screen.getByText(/right fix/)).toBeInTheDocument())
    const approveCall = calls.find((c) => c.url.includes('/actions/approve'))!
    expect(JSON.parse(approveCall.body!)).toEqual({ tool: 'scale_service', params: { service: 'payment-api', replicas: 4 } })
  })
})
