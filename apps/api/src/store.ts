import { readFile, writeFile } from 'node:fs/promises'
import type { Incident, Trace } from './types.js'

interface StoreData {
  incidents: Incident[]
  traces: Trace[]
}

const MAX_INCIDENTS = 500
const MAX_TRACES = 500

/** Persists incidents and traces as one JSON file, same pattern as mcp-write-safe's TaskStore and
 * agent-control-tower's ControlTowerStore: in memory with no file given, or loaded/saved to a single
 * file so history survives a restart without a separate database service. */
export class IncidentStore {
  private constructor(
    private incidents: Incident[],
    private traces: Trace[],
    private readonly file: string | undefined,
  ) {}

  static async load(file?: string): Promise<IncidentStore> {
    if (!file) return new IncidentStore([], [], undefined)
    try {
      const data = JSON.parse(await readFile(file, 'utf8')) as StoreData
      return new IncidentStore(data.incidents, data.traces, file)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return new IncidentStore([], [], file)
      throw e
    }
  }

  private async persist(): Promise<void> {
    if (!this.file) return
    await writeFile(this.file, JSON.stringify({ incidents: this.incidents, traces: this.traces }, null, 2) + '\n')
  }

  async addIncident(incident: Incident): Promise<void> {
    this.incidents = [incident, ...this.incidents].slice(0, MAX_INCIDENTS)
    await this.persist()
  }

  async updateIncident(id: string, patch: Partial<Incident>): Promise<Incident | undefined> {
    const incident = this.incidents.find((i) => i.id === id)
    if (!incident) return undefined
    Object.assign(incident, patch)
    await this.persist()
    return incident
  }

  listIncidents(limit = 50): Incident[] {
    return this.incidents.slice(0, limit)
  }

  getIncident(id: string): Incident | undefined {
    return this.incidents.find((i) => i.id === id)
  }

  async addTrace(trace: Trace): Promise<void> {
    this.traces = [trace, ...this.traces].slice(0, MAX_TRACES)
    await this.persist()
  }

  listTraces(limit = 50): Trace[] {
    return this.traces.slice(0, limit)
  }

  getTrace(id: string): Trace | undefined {
    return this.traces.find((t) => t.id === id)
  }
}
