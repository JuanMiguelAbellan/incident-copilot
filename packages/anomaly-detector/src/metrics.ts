import { mulberry32 } from './stats.js'

export type ServiceName = 'payment-api' | 'checkout-web' | 'inventory-sync'

export const SERVICES: ServiceName[] = ['payment-api', 'checkout-web', 'inventory-sync']

export interface MetricPoint {
  service: ServiceName
  tick: number
  cpu: number // 0-100
  latencyMs: number
  errorRate: number // 0-1
}

export type ScenarioKind = 'cpu_runaway' | 'latency_spike' | 'error_spike'

export interface Scenario {
  kind: ScenarioKind
  service: ServiceName
  /** Tick the scenario starts injecting at (inclusive). */
  startTick: number
  /** How many ticks it lasts. */
  durationTicks: number
}

const BASELINE: Record<ServiceName, { cpu: number; latencyMs: number; errorRate: number }> = {
  'payment-api': { cpu: 30, latencyMs: 80, errorRate: 0.01 },
  'checkout-web': { cpu: 25, latencyMs: 120, errorRate: 0.02 },
  'inventory-sync': { cpu: 20, latencyMs: 200, errorRate: 0.005 },
}

/** Additive effect of one scenario kind on the baseline, scaled by how far into the scenario we are
 * (ramps up over the first third, holds, so it looks like a real degrading incident rather than a
 * step). Each scenario also nudges the other two metrics, the way a real incident does — a CPU
 * runaway drags latency up with it, a timeout storm produces retries that spike errors and latency
 * together — which is also what makes a multi-feature isolation forest actually earn its place here:
 * a single-metric-only shift is hard to separate from noise when the forest also sees two calm
 * dimensions on every split. */
function scenarioOffset(kind: ScenarioKind, progress: number): Partial<Record<'cpu' | 'latencyMs' | 'errorRate', number>> {
  const ramp = Math.min(1, progress / 0.3)
  switch (kind) {
    case 'cpu_runaway':
      return { cpu: 55 * ramp, latencyMs: 180 * ramp, errorRate: 0.04 * ramp }
    case 'latency_spike':
      return { latencyMs: 600 * ramp, errorRate: 0.06 * ramp, cpu: 10 * ramp }
    case 'error_spike':
      return { errorRate: 0.35 * ramp, latencyMs: 150 * ramp, cpu: 8 * ramp }
  }
}

/** Which remediation actually addresses each scenario kind — a stuck process or bad deploy needs a
 * restart, a pure capacity problem needs more replicas. Applying the other one does nothing. */
export const CORRECT_REMEDY: Record<ScenarioKind, 'restart' | 'scale'> = {
  cpu_runaway: 'scale',
  latency_spike: 'restart',
  error_spike: 'restart',
}

/** Generates one noisy metric point per service per tick, applying any scenario active at that tick.
 * Deterministic given a seed, so a demo run and its test are reproducible. */
export class SyntheticMetricsFeed {
  private rand: () => number
  private tick = 0
  private fixedAtTick = new Map<Scenario, number>()

  constructor(
    private scenarios: Scenario[] = [],
    seed = 1,
  ) {
    this.rand = mulberry32(seed)
  }

  private noise(spread: number): number {
    return (this.rand() - 0.5) * 2 * spread
  }

  /** Adds a scenario to the running feed — used to inject incidents on a live, ongoing feed instead
   * of only a fixed schedule set up front. */
  addScenario(scenario: Scenario): void {
    this.scenarios.push(scenario)
  }

  hasActiveScenario(tick = this.tick): boolean {
    return SERVICES.some((s) => this.activeScenarioFor(s, tick) !== undefined)
  }

  /** Applies a remediation at the current tick. If the given service has an active, not-yet-fixed
   * scenario and `action` is the one that actually addresses its kind, the scenario's effect decays
   * to zero over the next few ticks instead of continuing on schedule. Otherwise nothing changes —
   * the wrong remedy genuinely doesn't help, and the metrics will show that. */
  applyRemediation(service: ServiceName, action: 'restart' | 'scale'): { matchedScenario: boolean } {
    const active = this.activeScenarioFor(service, this.tick)
    if (!active || this.fixedAtTick.has(active.scenario)) return { matchedScenario: false }
    if (CORRECT_REMEDY[active.scenario.kind] !== action) return { matchedScenario: false }
    this.fixedAtTick.set(active.scenario, this.tick)
    return { matchedScenario: true }
  }

  private activeScenarioFor(service: ServiceName, tick: number): { scenario: Scenario; progress: number } | undefined {
    for (const s of this.scenarios) {
      if (s.service !== service) continue
      if (tick < s.startTick || tick >= s.startTick + s.durationTicks) continue
      return { scenario: s, progress: (tick - s.startTick + 1) / s.durationTicks }
    }
    return undefined
  }

  /** Advances one tick and returns the point for every service. */
  next(): MetricPoint[] {
    const tick = this.tick++
    return SERVICES.map((service) => {
      const base = BASELINE[service]
      const active = this.activeScenarioFor(service, tick)
      let offset = active ? scenarioOffset(active.scenario.kind, active.progress) : {}
      const fixedAt = active && this.fixedAtTick.get(active.scenario)
      if (active && fixedAt !== undefined) {
        const decay = Math.max(0, 1 - (tick - fixedAt) / 5)
        offset = Object.fromEntries(Object.entries(offset).map(([k, v]) => [k, v! * decay]))
      }
      return {
        service,
        tick,
        cpu: clamp(base.cpu + (offset.cpu ?? 0) + this.noise(4), 0, 100),
        latencyMs: Math.max(5, base.latencyMs + (offset.latencyMs ?? 0) + this.noise(15)),
        errorRate: clamp(base.errorRate + (offset.errorRate ?? 0) + this.noise(0.01), 0, 1),
      }
    })
  }

  /** True when a scenario is active and not yet decayed away by a correct remediation — i.e. still
   * really degrading the service, which is the ground truth the detector is scored against. */
  isAnomalous(service: ServiceName, tick: number): boolean {
    const active = this.activeScenarioFor(service, tick)
    if (!active) return false
    const fixedAt = this.fixedAtTick.get(active.scenario)
    return fixedAt === undefined || tick - fixedAt < 5
  }
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x))
}

export function metricFeatureVector(p: MetricPoint): number[] {
  return [p.cpu, p.latencyMs, p.errorRate * 100]
}
