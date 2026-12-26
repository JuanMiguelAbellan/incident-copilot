import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildIsolationForest, isolationScore } from '../src/isolationForest.js'
import { mulberry32 } from '../src/stats.js'

function randomPointNear(center: number[], spread: number, rand: () => number): number[] {
  return center.map((c) => c + (rand() * 2 - 1) * spread)
}

test('scores a clear outlier higher than points from the dense cluster', () => {
  const rand = mulberry32(42)
  const inliers = Array.from({ length: 200 }, () => randomPointNear([0.5, 0.5, 0.5], 0.05, rand))
  const outlier = [5, 5, 5]

  const forest = buildIsolationForest(inliers, 100, 128, 7)
  const maxInlierScore = Math.max(...inliers.slice(0, 20).map((p) => isolationScore(forest, p)))
  const outlierScore = isolationScore(forest, outlier)

  assert.ok(outlierScore > maxInlierScore)
})

test('is deterministic for a fixed seed', () => {
  const rand = mulberry32(1)
  const data = Array.from({ length: 50 }, () => randomPointNear([0, 0, 0], 1, rand))
  const forestA = buildIsolationForest(data, 20, 32, 99)
  const forestB = buildIsolationForest(data, 20, 32, 99)
  assert.equal(isolationScore(forestA, [0.3, -0.2, 0.1]), isolationScore(forestB, [0.3, -0.2, 0.1]))
})

test('handles a dataset smaller than the requested sample size', () => {
  const forest = buildIsolationForest([[0, 0, 0], [1, 1, 1], [0.5, 0.5, 0.5]], 10, 256, 3)
  assert.doesNotThrow(() => isolationScore(forest, [0, 0, 0]))
})
