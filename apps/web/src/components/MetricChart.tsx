import { useEffect, useState } from 'react'
import { fetchMetricHistory } from '../api'
import type { MetricPoint, ServiceName } from '../types'

const WIDTH = 340
const HEIGHT = 110
const PADDING = { top: 10, right: 8, bottom: 8, left: 8 }

/** Each series is normalized to its own min/max within the visible window — cpu, latency and error
 * rate live on wildly different scales, and what matters here is "is this one rising", not comparing
 * absolute values across series. */
function normalize(values: number[]): number[] {
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  return values.map((v) => (v - min) / span)
}

function Sparkline({ points, cpuHigh, latencyHigh, errorHigh }: { points: MetricPoint[]; cpuHigh: boolean; latencyHigh: boolean; errorHigh: boolean }) {
  if (points.length < 2) return <p className="muted">warming up…</p>
  const plotWidth = WIDTH - PADDING.left - PADDING.right
  const plotHeight = HEIGHT - PADDING.top - PADDING.bottom
  const xFor = (i: number) => PADDING.left + (i / (points.length - 1)) * plotWidth
  const yFor = (v: number) => PADDING.top + plotHeight - v * plotHeight
  const line = (values: number[]) => normalize(values).map((v, i) => `${i === 0 ? 'M' : 'L'} ${xFor(i)} ${yFor(v)}`).join(' ')

  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="metric_chart" role="img" aria-label="cpu, latency and error rate over time">
      <path d={line(points.map((p) => p.cpu))} fill="none" stroke={cpuHigh ? 'var(--danger)' : 'var(--accent)'} strokeWidth={1.75} />
      <path
        d={line(points.map((p) => p.latencyMs))}
        fill="none"
        stroke={latencyHigh ? 'var(--danger)' : 'var(--ok)'}
        strokeWidth={1.75}
        strokeDasharray="4 2"
      />
      <path
        d={line(points.map((p) => p.errorRate))}
        fill="none"
        stroke={errorHigh ? 'var(--danger)' : 'var(--muted)'}
        strokeWidth={1.75}
        strokeDasharray="1 2"
      />
    </svg>
  )
}

export default function MetricChart({ apiBase, service, highlighted }: { apiBase: string; service: ServiceName; highlighted: boolean }) {
  const [points, setPoints] = useState<MetricPoint[]>([])

  useEffect(() => {
    let cancelled = false
    const poll = () => fetchMetricHistory(apiBase, service, 60).then((p) => !cancelled && setPoints(p)).catch(() => {})
    poll()
    const id = setInterval(poll, 1000)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [apiBase, service])

  const latest = points[points.length - 1]
  const cpuHigh = (latest?.cpu ?? 0) > 65
  const latencyHigh = (latest?.latencyMs ?? 0) > 350
  const errorHigh = (latest?.errorRate ?? 0) > 0.08

  return (
    <div className={`metric_card${highlighted ? ' metric_card_highlighted' : ''}`}>
      <div className="metric_card_header">
        <strong>{service}</strong>
        {latest && (
          <span className="muted mono">
            cpu {latest.cpu.toFixed(0)}% · p99 {latest.latencyMs.toFixed(0)}ms · err {(latest.errorRate * 100).toFixed(1)}%
          </span>
        )}
      </div>
      <Sparkline points={points} cpuHigh={cpuHigh} latencyHigh={latencyHigh} errorHigh={errorHigh} />
    </div>
  )
}
