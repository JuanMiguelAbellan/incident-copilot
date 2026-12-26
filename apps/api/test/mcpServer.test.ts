import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { WorldStore } from 'remediation-mcp'
import { connectRemediationServer } from '../src/mcpServer.js'

test('spawns the real remediation-mcp subprocess and bridges all six of its tools', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'incident-copilot-world-'))
  const stateFile = join(dir, 'world.json')
  try {
    const { tools, close } = await connectRemediationServer(stateFile)
    try {
      const names = tools.map((t) => t.name).sort()
      assert.deepEqual(names, ['get_metric_history', 'get_recent_logs', 'list_actions', 'list_services', 'restart_service', 'scale_service'])
    } finally {
      await close()
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('reads back a metric snapshot seeded before the subprocess was spawned, over the real protocol', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'incident-copilot-world-'))
  const stateFile = join(dir, 'world.json')
  try {
    const store = await WorldStore.load(stateFile)
    await store.setMetricsSnapshot('payment-api', [{ service: 'payment-api', tick: 1, cpu: 91, latencyMs: 500, errorRate: 0.02 }])

    const { tools, close } = await connectRemediationServer(stateFile)
    try {
      const getLogs = tools.find((t) => t.name === 'get_recent_logs')!
      const result = (await getLogs.run({ service: 'payment-api', lines: 1 })) as string
      assert.match(result, /worker pool/)
    } finally {
      await close()
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('restart_service without confirm, over the real protocol, applies nothing', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'incident-copilot-world-'))
  const stateFile = join(dir, 'world.json')
  try {
    const { tools, close } = await connectRemediationServer(stateFile)
    try {
      const restart = tools.find((t) => t.name === 'restart_service')!
      const result = (await restart.run({ service: 'payment-api' })) as string
      assert.match(result, /confirm: true/)
    } finally {
      await close()
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
