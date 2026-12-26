import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SyntheticMetricsFeed } from '../src/metrics.js'

function advanceTo(feed: SyntheticMetricsFeed, tick: number) {
  while (true) {
    const points = feed.next()
    if (points[0]!.tick >= tick) return points
  }
}

test('the correct remedy decays the scenario to baseline instead of letting it run its course', () => {
  const feed = new SyntheticMetricsFeed([{ kind: 'cpu_runaway', service: 'payment-api', startTick: 10, durationTicks: 50 }], 1)
  advanceTo(feed, 20) // well into the ramp, scenario would otherwise still be active until tick 60

  const { matchedScenario } = feed.applyRemediation('payment-api', 'scale')
  assert.equal(matchedScenario, true)

  advanceTo(feed, 30)
  assert.equal(feed.isAnomalous('payment-api', 30), false)
})

test('the wrong remedy does nothing — the scenario keeps running', () => {
  const feed = new SyntheticMetricsFeed([{ kind: 'cpu_runaway', service: 'payment-api', startTick: 10, durationTicks: 50 }], 1)
  advanceTo(feed, 20)

  const { matchedScenario } = feed.applyRemediation('payment-api', 'restart')
  assert.equal(matchedScenario, false)
  assert.equal(feed.isAnomalous('payment-api', 20), true)
})

test('addScenario injects an incident into an already-running feed', () => {
  const feed = new SyntheticMetricsFeed([], 1)
  advanceTo(feed, 15)
  assert.equal(feed.hasActiveScenario(15), false)

  feed.addScenario({ kind: 'error_spike', service: 'checkout-web', startTick: 16, durationTicks: 10 })
  advanceTo(feed, 18)
  assert.equal(feed.isAnomalous('checkout-web', 18), true)
})

test('applyRemediation on a service with no active scenario is a no-op', () => {
  const feed = new SyntheticMetricsFeed([], 1)
  assert.equal(feed.applyRemediation('payment-api', 'restart').matchedScenario, false)
})
