import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { WorldStore } from '../src/store.js'
import { createServer } from '../src/server.js'

/** A real MCP client connected to the real server over an in-memory transport (full protocol, no subprocess). */
export async function connectedClient(store?: WorldStore) {
  const server = createServer(store ?? (await WorldStore.load()))
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test-client', version: '0.0.0' })
  await Promise.all([server.connect(serverSide), client.connect(clientSide)])
  return { client, close: async () => { await client.close(); await server.close() } }
}

export function textOf(result: unknown): string {
  const content = (result as { content?: { type: string; text?: string }[] }).content ?? []
  return content.map((c) => c.text ?? '').join('\n')
}

export function point(service: 'payment-api' | 'checkout-web' | 'inventory-sync', tick: number, overrides: Partial<{ cpu: number; latencyMs: number; errorRate: number }> = {}) {
  return { service, tick, cpu: 25, latencyMs: 100, errorRate: 0.01, ...overrides }
}
