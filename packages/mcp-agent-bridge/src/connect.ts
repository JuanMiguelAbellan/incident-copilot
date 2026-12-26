import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

export interface StdioServerOptions {
  command: string
  args?: string[]
  env?: Record<string, string>
  clientName?: string
}

/** Spawns an MCP server as a subprocess over stdio and returns a connected Client. Caller owns the
 * returned client and should `await client.close()` when done — closing it also ends the subprocess. */
export async function connectStdioServer(options: StdioServerOptions): Promise<Client> {
  const transport = new StdioClientTransport({
    command: options.command,
    args: options.args ?? [],
    env: options.env,
  })
  const client = new Client({ name: options.clientName ?? 'agent-control-tower', version: '0.1.0' })
  await client.connect(transport)
  return client
}
