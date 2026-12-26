import { readFile, writeFile } from 'node:fs/promises'
import { SERVICES } from 'anomaly-detector'
import type { ActionLogEntry, MetricPoint, RemediationEvent, ServiceName, ServiceState, StoreData } from './types.js'

export class UnknownServiceError extends Error {
  constructor(service: string) {
    super(`unknown service "${service}" — known services: ${SERVICES.join(', ')}`)
  }
}

/** The MCP server's view of "the fleet": each service's recent metric window (written by whoever owns
 * the live feed, normally apps/api right before it spawns this server to investigate an incident),
 * its replica count, and a log of every restart/scale call — confirmed or not, applied or not — for
 * audit. Persisted as one JSON file, same pattern as mcp-write-safe's TaskStore. */
export class WorldStore {
  private constructor(
    private metrics: Partial<Record<ServiceName, MetricPoint[]>>,
    private services: Partial<Record<ServiceName, ServiceState>>,
    private actions: ActionLogEntry[],
    private remediations: RemediationEvent[],
    private readonly file: string | undefined,
  ) {}

  static async load(file?: string): Promise<WorldStore> {
    if (!file) return new WorldStore({}, {}, [], [], undefined)
    try {
      const data = JSON.parse(await readFile(file, 'utf8')) as StoreData
      return new WorldStore(data.metrics, data.services, data.actions, data.remediations, file)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return new WorldStore({}, {}, [], [], file)
      throw e
    }
  }

  private async persist(): Promise<void> {
    if (!this.file) return
    const data: StoreData = { metrics: this.metrics, services: this.services, actions: this.actions, remediations: this.remediations }
    await writeFile(this.file, JSON.stringify(data, null, 2) + '\n')
  }

  private requireService(service: string): asserts service is ServiceName {
    if (!SERVICES.includes(service as ServiceName)) throw new UnknownServiceError(service)
  }

  private stateOf(service: ServiceName): ServiceState {
    return this.services[service] ?? { replicas: 1 }
  }

  /** Called by the process that owns the live feed, not exposed as an MCP tool — seeding/refreshing
   * what this server can see before an agent investigates. */
  async setMetricsSnapshot(service: ServiceName, points: MetricPoint[]): Promise<void> {
    this.metrics[service] = points
    this.services[service] ??= { replicas: 1 }
    await this.persist()
  }

  getMetricHistory(service: string, lastN = 20): MetricPoint[] {
    this.requireService(service)
    return (this.metrics[service] ?? []).slice(-lastN)
  }

  currentTick(service: ServiceName): number {
    const points = this.metrics[service] ?? []
    return points.length ? points[points.length - 1]!.tick : 0
  }

  listServices(): { service: ServiceName; replicas: number }[] {
    return SERVICES.map((service) => ({ service, replicas: this.stateOf(service).replicas }))
  }

  async restartService(service: string, confirm: boolean): Promise<{ applied: boolean; message: string }> {
    this.requireService(service)
    if (!confirm) {
      const message = `This would restart ${service}, briefly dropping in-flight requests. It clears a stuck process but does nothing for a capacity problem. Resend with confirm: true to proceed.`
      await this.logAction('restart_service', service, false, false, message)
      return { applied: false, message }
    }
    const tick = this.currentTick(service)
    this.remediations.push({ service, action: 'restart', tick })
    const message = `restarted ${service} at tick ${tick}.`
    await this.logAction('restart_service', service, true, true, message)
    return { applied: true, message }
  }

  async scaleService(service: string, replicas: number, confirm: boolean): Promise<{ applied: boolean; message: string }> {
    this.requireService(service)
    if (!Number.isInteger(replicas) || replicas < 1 || replicas > 10) {
      throw new Error(`replicas must be an integer between 1 and 10, got ${replicas}`)
    }
    const current = this.stateOf(service).replicas
    if (!confirm) {
      const message = `This would scale ${service} from ${current} to ${replicas} replicas. Spreads load across more instances; does nothing for a stuck process or a bad deploy. Resend with confirm: true to proceed.`
      await this.logAction('scale_service', service, false, false, message)
      return { applied: false, message }
    }
    const tick = this.currentTick(service)
    this.services[service] = { replicas }
    this.remediations.push({ service, action: 'scale', tick, replicas })
    const message = `scaled ${service} from ${current} to ${replicas} replicas at tick ${tick}.`
    await this.logAction('scale_service', service, true, true, message)
    return { applied: true, message }
  }

  listActions(limit = 20): ActionLogEntry[] {
    return this.actions.slice(-limit).reverse()
  }

  listRemediations(): RemediationEvent[] {
    return [...this.remediations]
  }

  private async logAction(tool: ActionLogEntry['tool'], service: ServiceName, confirm: boolean, applied: boolean, summary: string): Promise<void> {
    this.actions.push({ ts: new Date().toISOString(), tool, service, confirm, applied, summary })
    await this.persist()
  }
}
