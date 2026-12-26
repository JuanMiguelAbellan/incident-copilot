export type ServiceName = 'payment-api' | 'checkout-web' | 'inventory-sync'

export interface MetricPoint {
  service: ServiceName
  tick: number
  cpu: number
  latencyMs: number
  errorRate: number
}

export interface TraceStep {
  ts: string
  type: 'tool_call' | 'tool_result' | 'tool_error' | 'final_answer'
  tool?: string
  params?: Record<string, unknown>
  result?: unknown
  error?: string
  text?: string
  elapsedMs?: number
}

export interface PendingApproval {
  tool: 'restart_service' | 'scale_service'
  params: Record<string, unknown>
}

export interface Trace {
  id: string
  incidentId: string
  question: string
  model: string
  startedAt: string
  finishedAt: string
  totalElapsedMs: number
  toolCallCount: number
  finalAnswer: string
  steps: TraceStep[]
  pendingApproval?: PendingApproval
}

export type IncidentStatus = 'open' | 'investigating' | 'resolved'

export interface Incident {
  id: string
  service: ServiceName
  openedAtTick: number
  resolvedAtTick?: number
  status: IncidentStatus
  peakScore: number
  traceIds: string[]
  remediation?: { action: 'restart' | 'scale'; appliedAtTick: number; replicas?: number; matched: boolean }
}

export interface MetricsSummary {
  incidentCount: number
  openCount: number
  resolvedCount: number
  remediationsApplied: number
  remediationAccuracy: number | null
}
