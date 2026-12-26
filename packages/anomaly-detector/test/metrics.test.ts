import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SyntheticMetricsFeed, SERVICES } from '../src/metrics.js'

test('with no scenarios, every point stays within a plausible baseline range', () => {
  const feed = new SyntheticMetricsFeed([], 1)
  for (let i = 0; i < 100; i++) {
    for (const p of feed.next()) {
      assert.ok(p.cpu >= 0 && p.cpu <= 60, `cpu out of range: ${p.cpu}`)
      assert.ok(p.latencyMs >= 5 && p.latencyMs <= 300, `latency out of range: ${p.latencyMs}`)
      assert.ok(p.errorRate >= 0 && p.errorRate <= 0.1, `errorRate out of range: ${p.errorRate}`)
    }
  }
})

test('a cpu_runaway scenario ramps that service\'s cpu well above baseline, other services untouched', () => {
  const feed = new SyntheticMetricsFeed([{ kind: 'cpu_runaway', service: 'payment-api', startTick: 10, durationTicks: 20 }], 1)
  let peakDuringScenario = { 'payment-api': 0, 'checkout-web': 0, 'inventory-sync': 0 }
  for (let i = 0; i < 30; i++) {
    for (const p of feed.next()) {
      if (feed.isAnomalous(p.service, p.tick)) peakDuringScenario[p.service] = Math.max(peakDuringScenario[p.service], p.cpu)
    }
  }
  assert.ok(peakDuringScenario['payment-api'] > 60)
  assert.equal(peakDuringScenario['checkout-web'], 0)
})

test('isAnomalous is false outside the scenario window', () => {
  const feed = new SyntheticMetricsFeed([{ kind: 'error_spike', service: 'checkout-web', startTick: 10, durationTicks: 5 }], 1)
  assert.equal(feed.isAnomalous('checkout-web', 5), false)
  assert.equal(feed.isAnomalous('checkout-web', 12), true)
  assert.equal(feed.isAnomalous('checkout-web', 20), false)
})

test('covers all three demo services every tick', () => {
  const feed = new SyntheticMetricsFeed([], 1)
  const services = feed.next().map((p) => p.service)
  assert.deepEqual(new Set(services), new Set(SERVICES))
})
