#!/usr/bin/env node
import { createOllamaClient } from 'react-agent-loop'
import { buildServer } from './server.js'
import { IncidentStore } from './store.js'
import { DetectionLoop } from './detectionLoop.js'
import { LiveRemediationGateway } from './worldGateway.js'

function option(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}

async function main() {
  const port = Number(option('port') ?? process.env.PORT ?? 3001)
  const file = option('file') ?? process.env.STORE_FILE
  const stateFile = option('state-file') ?? process.env.WORLD_STATE_FILE ?? '/tmp/incident-copilot-world.json'

  const store = await IncidentStore.load(file)
  const detectionLoop = new DetectionLoop(store)
  detectionLoop.start()

  const app = buildServer({
    store,
    getHistory: (service, lastN) => detectionLoop.getHistory(service, lastN),
    gateway: new LiveRemediationGateway(detectionLoop, stateFile),
    createChatClient: (model, ollamaHost) => createOllamaClient({ host: ollamaHost ?? 'http://127.0.0.1:11434', model }),
    defaultModel: process.env.DEFAULT_MODEL ?? 'qwen2.5:3b',
  })

  await app.listen({ port, host: '0.0.0.0' })
  console.log(`[incident-copilot-api] listening on :${port}${file ? `, persisting to ${file}` : ' (in-memory only)'}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
