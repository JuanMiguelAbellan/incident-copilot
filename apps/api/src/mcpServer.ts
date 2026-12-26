import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import type { Tool } from 'react-agent-loop'
import { connectStdioServer, mcpToolsAsAgentTools } from 'mcp-agent-bridge'
import { resolvePackageBin } from './resolveBin.js'

export interface ConnectedRemediation {
  tools: Tool[]
  close: () => Promise<void>
}

/** Spawns remediation-mcp over stdio, pointed at the state file the caller has already seeded with
 * the service's current metric history (see WorldStore.setMetricsSnapshot), and bridges its tools for
 * a react-agent-loop agent. One fresh subprocess per investigation — same lifecycle as
 * agent-control-tower's connectMcpServers. */
export async function connectRemediationServer(stateFile: string): Promise<ConnectedRemediation> {
  const client: Client = await connectStdioServer({ command: 'node', args: [resolvePackageBin('remediation-mcp'), '--file', stateFile] })
  const tools = await mcpToolsAsAgentTools(client)
  return { tools, close: () => client.close() }
}
