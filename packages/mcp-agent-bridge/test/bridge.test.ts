import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { z } from 'zod'
import { mcpToolsAsAgentTools } from '../src/bridge.js'

/** A tiny fake MCP server with one read tool, one tool that can fail, and one that returns a result
 * long enough to exercise truncation — enough surface to test the bridge without depending on a real
 * server package. */
function fakeServer(): McpServer {
  const server = new McpServer({ name: 'fake', version: '0.0.0' })

  server.registerTool(
    'echo',
    { description: 'Echoes back the given text.', inputSchema: { text: z.string() } },
    async ({ text }) => ({ content: [{ type: 'text' as const, text: `echo: ${text}` }] }),
  )

  server.registerTool(
    'mightFail',
    { description: 'Fails when told to.', inputSchema: { fail: z.boolean() } },
    async ({ fail }) =>
      fail
        ? { isError: true as const, content: [{ type: 'text' as const, text: 'told to fail' }] }
        : { content: [{ type: 'text' as const, text: 'ok' }] },
  )

  server.registerTool(
    'longResult',
    { description: 'Returns a long result.', inputSchema: {} },
    async () => ({ content: [{ type: 'text' as const, text: 'x'.repeat(10) }] }),
  )

  return server
}

async function connectedBridgeTools(options?: Parameters<typeof mcpToolsAsAgentTools>[1]) {
  const server = fakeServer()
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test-client', version: '0.0.0' })
  await Promise.all([server.connect(serverSide), client.connect(clientSide)])
  const tools = await mcpToolsAsAgentTools(client, options)
  return { tools, close: async () => { await client.close(); await server.close() } }
}

test('lists every tool on the server, with its description and a readable parameter hint', async () => {
  const { tools, close } = await connectedBridgeTools()
  try {
    const names = tools.map((t) => t.name).sort()
    assert.deepEqual(names, ['echo', 'longResult', 'mightFail'])
    const echo = tools.find((t) => t.name === 'echo')!
    assert.equal(echo.description, 'Echoes back the given text.')
    assert.equal(echo.parameters, '{"text": string}')
  } finally {
    await close()
  }
})

test('a successful call returns the tool\'s text content', async () => {
  const { tools, close } = await connectedBridgeTools()
  try {
    const echo = tools.find((t) => t.name === 'echo')!
    await assert.doesNotReject(async () => {
      const result = await echo.run({ text: 'hi' })
      assert.equal(result, 'echo: hi')
    })
  } finally {
    await close()
  }
})

test('an MCP isError result is raised as a real exception, not returned as a value', async () => {
  const { tools, close } = await connectedBridgeTools()
  try {
    const mightFail = tools.find((t) => t.name === 'mightFail')!
    await assert.rejects(() => mightFail.run({ fail: true }), /told to fail/)
    await assert.doesNotReject(() => mightFail.run({ fail: false }))
  } finally {
    await close()
  }
})

test('truncates a result longer than maxResultChars', async () => {
  const { tools, close } = await connectedBridgeTools({ maxResultChars: 5 })
  try {
    const longResult = tools.find((t) => t.name === 'longResult')!
    const result = (await longResult.run({})) as string
    assert.ok(result.startsWith('xxxxx'))
    assert.match(result, /truncated/)
  } finally {
    await close()
  }
})
