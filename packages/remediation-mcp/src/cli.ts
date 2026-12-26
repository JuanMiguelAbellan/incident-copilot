#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { WorldStore } from './store.js'
import { createServer, VERSION } from './server.js'

const HELP = `remediation-mcp ${VERSION} — an MCP server over a simulated service fleet, with confirm-gated remediations.

usage: remediation-mcp [options]

  --file <path>   read/persist the fleet's metric snapshot, replica counts and action log as JSON here
  -h, --help
`

// stdout is the MCP protocol channel: anything else printed there would corrupt it. All logging goes to stderr.
const log = (msg: string) => process.stderr.write(`[remediation-mcp] ${msg}\n`)

function option(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}

async function main() {
  const args = process.argv.slice(2)
  if (args.includes('-h') || args.includes('--help')) {
    process.stderr.write(HELP)
    process.exit(0)
  }

  const file = option('file')
  if (!file) log('no --file given: this server will see no metric history and nothing it does will persist.')
  const store = await WorldStore.load(file)
  log(`loaded${file ? ` from ${file}` : ''}`)
  await createServer(store).connect(new StdioServerTransport())
}

main().catch((e) => {
  log(`fatal: ${e instanceof Error ? e.message : e}`)
  process.exit(1)
})
