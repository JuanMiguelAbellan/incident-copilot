import assert from 'node:assert/strict'
import { test } from 'node:test'
import { logLinesFor } from '../src/logLines.js'
import { point } from './helpers.js'

test('a healthy point produces an INFO line', () => {
  const [line] = logLinesFor(point('payment-api', 1))
  assert.match(line!, /^INFO/)
})

test('high cpu alone warns about gc pressure, not queueing', () => {
  const [line] = logLinesFor(point('payment-api', 1, { cpu: 80 }))
  assert.match(line!, /WARN.*gc pressure/)
})

test('high cpu and high latency together warns about worker pool exhaustion', () => {
  const [line] = logLinesFor(point('payment-api', 1, { cpu: 80, latencyMs: 500 }))
  assert.match(line!, /WARN.*worker pool/)
})

test('high latency and high errors together escalates to a circuit-breaker error', () => {
  const [line] = logLinesFor(point('payment-api', 1, { latencyMs: 500, errorRate: 0.2 }))
  assert.match(line!, /ERROR.*circuit breaker/)
})

test('never mentions a scenario kind, only symptoms', () => {
  const [line] = logLinesFor(point('payment-api', 1, { cpu: 90, latencyMs: 600, errorRate: 0.3 }))
  assert.doesNotMatch(line!, /cpu_runaway|latency_spike|error_spike|scenario/i)
})
