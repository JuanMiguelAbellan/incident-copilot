import { randomUUID } from 'node:crypto'
import {
  AnomalyDetector,
  SERVICES,
  SyntheticMetricsFeed,
  mulberry32,
  type MetricPoint,
  type ScenarioKind,
  type ServiceName,
} from 'anomaly-detector'
import type { IncidentStore } from './store.js'
import type { Incident } from './types.js'

export interface DetectionLoopOptions {
  intervalMs?: number
  seed?: number
  historySize?: number
  /** Consecutive non-anomalous ticks before an open incident is considered resolved. */
  quietTicksToResolve?: number
  /** Chance, checked every tick, of injecting a new random incident when none is currently active. */
  injectionChance?: number
}

const DEFAULTS: Required<DetectionLoopOptions> = {
  intervalMs: 400,
  seed: 1,
  historySize: 150,
  quietTicksToResolve: 8,
  injectionChance: 0.004,
}

const SCENARIO_KINDS: ScenarioKind[] = ['cpu_runaway', 'latency_spike', 'error_spike']

/** Owns the live synthetic metrics feed: ticks it, scores every point with an isolation forest, opens
 * an Incident in the store when one flags, resolves it once the service has been quiet for a while,
 * and occasionally injects a brand new random incident so a long-running demo keeps producing them
 * instead of going quiet forever after its first scripted scenario ends. */
export class DetectionLoop {
  readonly feed: SyntheticMetricsFeed
  private readonly opts: Required<DetectionLoopOptions>
  private readonly detectors: Record<ServiceName, AnomalyDetector>
  private readonly history: Record<ServiceName, MetricPoint[]>
  private readonly quietTicks: Record<ServiceName, number> = { 'payment-api': 0, 'checkout-web': 0, 'inventory-sync': 0 }
  private readonly activeIncidentId: Partial<Record<ServiceName, string>> = {}
  private readonly rand: () => number
  private timer: ReturnType<typeof setInterval> | undefined

  constructor(private readonly store: IncidentStore, options: DetectionLoopOptions = {}) {
    this.opts = { ...DEFAULTS, ...options }
    this.feed = new SyntheticMetricsFeed([], this.opts.seed)
    this.rand = mulberry32(this.opts.seed + 1)
    this.detectors = {
      'payment-api': new AnomalyDetector({ seed: this.opts.seed + 2 }),
      'checkout-web': new AnomalyDetector({ seed: this.opts.seed + 3 }),
      'inventory-sync': new AnomalyDetector({ seed: this.opts.seed + 4 }),
    }
    this.history = { 'payment-api': [], 'checkout-web': [], 'inventory-sync': [] }
  }

  start(): void {
    this.timer ??= setInterval(() => void this.tick(), this.opts.intervalMs)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
  }

  getHistory(service: ServiceName, lastN = 50): MetricPoint[] {
    return this.history[service].slice(-lastN)
  }

  /** Called when a destructive remediation is confirmed and actually executed, so the live feed
   * reflects whether it was the right fix. */
  applyRemediation(service: ServiceName, action: 'restart' | 'scale'): { matchedScenario: boolean } {
    return this.feed.applyRemediation(service, action)
  }

  private maybeInjectIncident(tick: number): void {
    if (this.feed.hasActiveScenario(tick)) return
    if (this.rand() > this.opts.injectionChance) return
    const service = SERVICES[Math.floor(this.rand() * SERVICES.length)]!
    const kind = SCENARIO_KINDS[Math.floor(this.rand() * SCENARIO_KINDS.length)]!
    const durationTicks = 40 + Math.floor(this.rand() * 30)
    this.feed.addScenario({ kind, service, startTick: tick + 1, durationTicks })
  }

  /** Advances one tick. Exposed (not just driven by the internal timer) so tests can step it
   * synchronously instead of racing a real setInterval. */
  async tick(): Promise<void> {
    const points = this.feed.next()
    this.maybeInjectIncident(points[0]!.tick)

    for (const point of points) {
      const buffer = this.history[point.service]
      buffer.push(point)
      if (buffer.length > this.opts.historySize) buffer.shift()

      const { score, anomalous } = this.detectors[point.service].ingest(point)
      await this.updateIncidentState(point.service, point.tick, score, anomalous)
    }
  }

  private async updateIncidentState(service: ServiceName, tick: number, score: number, anomalous: boolean): Promise<void> {
    const activeId = this.activeIncidentId[service]

    if (anomalous) {
      this.quietTicks[service] = 0
      if (!activeId) {
        const incident: Incident = { id: randomUUID(), service, openedAtTick: tick, status: 'open', peakScore: score, traceIds: [] }
        await this.store.addIncident(incident)
        this.activeIncidentId[service] = incident.id
      } else {
        const incident = this.store.getIncident(activeId)
        if (incident && score > incident.peakScore) await this.store.updateIncident(activeId, { peakScore: score })
      }
      return
    }

    if (!activeId) return
    this.quietTicks[service]++
    if (this.quietTicks[service] >= this.opts.quietTicksToResolve) {
      await this.store.updateIncident(activeId, { status: 'resolved', resolvedAtTick: tick })
      delete this.activeIncidentId[service]
    }
  }
}
