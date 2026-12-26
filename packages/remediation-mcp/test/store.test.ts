import assert from 'node:assert/strict'
import { test } from 'node:test'
import { WorldStore, UnknownServiceError } from '../src/store.js'
import { point } from './helpers.js'

test('getMetricHistory on an unknown service throws, not an empty array', async () => {
  const store = await WorldStore.load()
  assert.throws(() => store.getMetricHistory('not-a-service'), UnknownServiceError)
})

test('restartService without confirm applies nothing and logs the dry run', async () => {
  const store = await WorldStore.load()
  await store.setMetricsSnapshot('payment-api', [point('payment-api', 5)])
  const result = await store.restartService('payment-api', false)
  assert.equal(result.applied, false)
  assert.equal(store.listRemediations().length, 0)
  assert.equal(store.listActions()[0]!.applied, false)
})

test('restartService with confirm applies and records a remediation at the current tick', async () => {
  const store = await WorldStore.load()
  await store.setMetricsSnapshot('payment-api', [point('payment-api', 5), point('payment-api', 6)])
  const result = await store.restartService('payment-api', true)
  assert.equal(result.applied, true)
  assert.deepEqual(store.listRemediations(), [{ service: 'payment-api', action: 'restart', tick: 6 }])
})

test('scaleService rejects an out-of-range replica count even with confirm', async () => {
  const store = await WorldStore.load()
  await assert.rejects(() => store.scaleService('payment-api', 0, true), /between 1 and 10/)
  await assert.rejects(() => store.scaleService('payment-api', 11, true), /between 1 and 10/)
})

test('scaleService with confirm updates the replica count listed by listServices', async () => {
  const store = await WorldStore.load()
  await store.scaleService('inventory-sync', 4, true)
  const services = store.listServices()
  assert.deepEqual(services.find((s) => s.service === 'inventory-sync'), { service: 'inventory-sync', replicas: 4 })
})

test('persists metrics, services and actions to disk and reloads them', async (t) => {
  const file = `/tmp/remediation-mcp-test-${Date.now()}.json`
  t.after(async () => {
    await import('node:fs/promises').then((fs) => fs.unlink(file).catch(() => {}))
  })

  const store = await WorldStore.load(file)
  await store.setMetricsSnapshot('checkout-web', [point('checkout-web', 1)])
  await store.scaleService('checkout-web', 3, true)

  const reloaded = await WorldStore.load(file)
  assert.equal(reloaded.getMetricHistory('checkout-web').length, 1)
  assert.deepEqual(reloaded.listServices().find((s) => s.service === 'checkout-web'), { service: 'checkout-web', replicas: 3 })
  assert.equal(reloaded.listRemediations().length, 1)
})
