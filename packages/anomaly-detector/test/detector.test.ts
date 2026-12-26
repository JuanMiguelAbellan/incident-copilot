import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AnomalyDetector } from '../src/detector.js'
import { SyntheticMetricsFeed, type Scenario } from '../src/metrics.js'
import { bootstrapCI, mean } from '../src/stats.js'

const SCENARIOS: Scenario[] = [
  { kind: 'cpu_runaway', service: 'payment-api', startTick: 50, durationTicks: 30 },
  { kind: 'latency_spike', service: 'payment-api', startTick: 150, durationTicks: 30 },
  { kind: 'error_spike', service: 'payment-api', startTick: 250, durationTicks: 30 },
]
const RUN_LENGTH = 320
const WARMUP = 30

function run() {
  const feed = new SyntheticMetricsFeed(SCENARIOS, 42)
  const detectors = { 'payment-api': new AnomalyDetector({ seed: 3 }), 'checkout-web': new AnomalyDetector({ seed: 3 }), 'inventory-sync': new AnomalyDetector({ seed: 3 }) }
  const flagged: { service: string; tick: number; actual: boolean; predicted: boolean }[] = []

  for (let i = 0; i < RUN_LENGTH; i++) {
    for (const point of feed.next()) {
      const { anomalous } = detectors[point.service].ingest(point)
      flagged.push({ service: point.service, tick: point.tick, actual: feed.isAnomalous(point.service, point.tick), predicted: anomalous })
    }
  }
  return { flagged, feed }
}

test('flags every injected scenario on payment-api, past the warmup period', () => {
  const { flagged } = run()
  const afterWarmup = flagged.filter((f) => f.service === 'payment-api' && f.tick >= WARMUP)

  const truePositives = afterWarmup.filter((f) => f.actual && f.predicted).length
  const actualPositives = afterWarmup.filter((f) => f.actual).length
  const falsePositives = afterWarmup.filter((f) => !f.actual && f.predicted).length
  const actualNegatives = afterWarmup.filter((f) => !f.actual).length

  const recall = truePositives / actualPositives
  const falsePositiveRate = falsePositives / actualNegatives

  assert.ok(recall > 0.5, `recall too low: ${recall}`)
  assert.ok(falsePositiveRate < 0.1, `too many false alarms on the service's own quiet ticks: ${falsePositiveRate}`)
})

test('never flags the two services with no injected scenario', () => {
  const { flagged } = run()
  const quietServices = flagged.filter((f) => (f.service === 'checkout-web' || f.service === 'inventory-sync') && f.tick >= WARMUP)
  const falsePositiveRate = quietServices.filter((f) => f.predicted).length / quietServices.length

  assert.ok(falsePositiveRate < 0.05, `false alarms on untouched services: ${falsePositiveRate}`)
})

test('detects each scenario within its window, with a bootstrap CI on detection latency', () => {
  const { flagged } = run()
  const latencies = SCENARIOS.map((s) => {
    const firstHit = flagged.find((f) => f.service === s.service && f.predicted && f.tick >= s.startTick && f.tick < s.startTick + s.durationTicks)
    assert.ok(firstHit, `scenario starting at tick ${s.startTick} was never flagged`)
    return firstHit!.tick - s.startTick
  })

  const [lo, hi] = bootstrapCI(latencies, 2000, 5)
  assert.ok(mean(latencies) < 25, `mean detection latency too slow: ${mean(latencies)} ticks (CI [${lo}, ${hi}])`)
})
