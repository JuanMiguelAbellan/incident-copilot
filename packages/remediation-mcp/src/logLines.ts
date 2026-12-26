import type { MetricPoint } from './types.js'

const CPU_HIGH = 65
const LATENCY_HIGH = 350
const ERROR_HIGH = 0.08

/** Synthesizes a plausible log line from a metric snapshot — symptoms only, never the scenario kind
 * that produced them, so an agent reading these has to diagnose like it would from a real log tail,
 * not read the answer off a label. */
export function logLinesFor(point: MetricPoint): string[] {
  const cpuHigh = point.cpu > CPU_HIGH
  const latencyHigh = point.latencyMs > LATENCY_HIGH
  const errorHigh = point.errorRate > ERROR_HIGH
  const prefix = `t+${point.tick} ${point.service}`

  if (cpuHigh && latencyHigh) return [`WARN  ${prefix}: requests queueing, worker pool near exhausted (cpu ${point.cpu.toFixed(0)}%)`]
  if (latencyHigh && errorHigh) return [`ERROR ${prefix}: upstream timeout, circuit breaker tripped (p99 ${point.latencyMs.toFixed(0)}ms)`]
  if (cpuHigh) return [`WARN  ${prefix}: cpu sustained above ${CPU_HIGH}% (${point.cpu.toFixed(0)}%), gc pressure likely`]
  if (latencyHigh) return [`WARN  ${prefix}: p99 latency elevated (${point.latencyMs.toFixed(0)}ms), slow downstream call suspected`]
  if (errorHigh) return [`ERROR ${prefix}: 5xx response rate climbing (${(point.errorRate * 100).toFixed(1)}%)`]
  return [`INFO  ${prefix}: healthy (cpu ${point.cpu.toFixed(0)}%, p99 ${point.latencyMs.toFixed(0)}ms, errors ${(point.errorRate * 100).toFixed(1)}%)`]
}
