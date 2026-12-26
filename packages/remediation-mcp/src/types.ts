import type { MetricPoint, ServiceName } from 'anomaly-detector'

export interface ServiceState {
  replicas: number
}

export interface ActionLogEntry {
  ts: string
  tool: 'restart_service' | 'scale_service'
  service: ServiceName
  confirm: boolean
  applied: boolean
  summary: string
}

/** A remediation the agent actually executed (confirm: true), so whoever owns the live metrics feed
 * (apps/api's detection loop) can tell whether the remedy it tried was the one that kind of incident
 * actually needed. */
export interface RemediationEvent {
  service: ServiceName
  action: 'restart' | 'scale'
  tick: number
  replicas?: number
}

export interface StoreData {
  metrics: Partial<Record<ServiceName, MetricPoint[]>>
  services: Partial<Record<ServiceName, ServiceState>>
  actions: ActionLogEntry[]
  remediations: RemediationEvent[]
}

export type { MetricPoint, ServiceName }
