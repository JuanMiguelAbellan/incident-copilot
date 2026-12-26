import { SERVICES, type ServiceName } from 'anomaly-detector'
import { WorldStore } from 'remediation-mcp'
import type { DetectionLoop } from './detectionLoop.js'
import { connectRemediationServer, type ConnectedRemediation } from './mcpServer.js'

export interface RemediationGateway {
  /** Seeds remediation-mcp's view of the fleet from the live feed's current history, then spawns and
   * bridges it for an agent to investigate with. */
  startInvestigation(service: ServiceName): Promise<ConnectedRemediation>
  /** Applies a human-approved remediation for real: records it in remediation-mcp's own store (so its
   * audit log matches what actually happened) and tells the live feed, which only reacts if this was
   * the remedy that actually addresses the active incident's kind. */
  applyConfirmed(
    service: ServiceName,
    tool: 'restart_service' | 'scale_service',
    params: Record<string, unknown>,
  ): Promise<{ applied: boolean; message: string; matchedScenario: boolean }>
}

export class LiveRemediationGateway implements RemediationGateway {
  constructor(
    private readonly detectionLoop: Pick<DetectionLoop, 'getHistory' | 'applyRemediation'>,
    private readonly stateFile: string,
  ) {}

  async startInvestigation(service: ServiceName): Promise<ConnectedRemediation> {
    const store = await WorldStore.load(this.stateFile)
    for (const s of SERVICES) await store.setMetricsSnapshot(s, this.detectionLoop.getHistory(s, 60))
    return connectRemediationServer(this.stateFile)
  }

  async applyConfirmed(
    service: ServiceName,
    tool: 'restart_service' | 'scale_service',
    params: Record<string, unknown>,
  ): Promise<{ applied: boolean; message: string; matchedScenario: boolean }> {
    const store = await WorldStore.load(this.stateFile)
    const result =
      tool === 'restart_service' ? await store.restartService(service, true) : await store.scaleService(service, Number(params.replicas) || 1, true)
    const { matchedScenario } = this.detectionLoop.applyRemediation(service, tool === 'restart_service' ? 'restart' : 'scale')
    return { ...result, matchedScenario }
  }
}
