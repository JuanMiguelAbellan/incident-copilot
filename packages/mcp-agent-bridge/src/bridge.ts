import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import type { Tool } from 'react-agent-loop'
import { schemaToHint } from './schema.js'

export interface BridgeOptions {
  /** Max characters of a tool result fed back to the agent, so one huge result can't blow the model's context. */
  maxResultChars?: number
}

interface McpContentBlock {
  type: string
  text?: string
}

interface McpToolResult {
  content?: McpContentBlock[]
  isError?: boolean
}

function resultToText(result: McpToolResult, maxChars: number): string {
  const text = (result.content ?? []).map((c) => (c.type === 'text' ? (c.text ?? '') : `[${c.type} content]`)).join('\n')
  return text.length > maxChars ? `${text.slice(0, maxChars)}\n[...truncated...]` : text
}

/**
 * Lists every tool on a connected MCP `Client` and wraps each as a react-agent-loop `Tool`: calling
 * it is a real MCP `tools/call` over the client's transport, not an in-process function call. MCP's
 * result shape (content blocks + an `isError` flag) is translated into react-agent-loop's plain
 * "return a value, or throw" convention, since that's the only contract `runReActAgent` understands.
 *
 * The agent is treated as no more trusted than any other MCP client: a server that returns
 * `isError: true` gets its error text raised as a real exception, so the agent sees a tool failure
 * (and the retry/replan behaviour `runReActAgent` already has for one) rather than a result it might
 * read as a success.
 */
export async function mcpToolsAsAgentTools(client: Client, options: BridgeOptions = {}): Promise<Tool[]> {
  const maxResultChars = options.maxResultChars ?? 4000
  const { tools } = await client.listTools()

  return tools.map((tool): Tool => ({
    name: tool.name,
    description: tool.description ?? tool.name,
    parameters: schemaToHint(tool.inputSchema as Parameters<typeof schemaToHint>[0]),
    async run(params: Record<string, unknown>) {
      const result = (await client.callTool({ name: tool.name, arguments: params })) as McpToolResult
      const text = resultToText(result, maxResultChars)
      if (result.isError) throw new Error(text || `${tool.name} failed with no error detail`)
      return text
    },
  }))
}
