import { useEffect, useState } from 'react'
import { fetchMetricsSummary } from '../api'
import type { MetricsSummary } from '../types'

export default function SummaryPanel({ apiBase }: { apiBase: string }) {
  const [summary, setSummary] = useState<MetricsSummary | null>(null)

  useEffect(() => {
    let cancelled = false
    const poll = () => fetchMetricsSummary(apiBase).then((s) => !cancelled && setSummary(s)).catch(() => {})
    poll()
    const id = setInterval(poll, 3000)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [apiBase])

  if (!summary) return null

  return (
    <section className="panel">
      <h2>Fleet summary</h2>
      <div className="metrics_grid">
        <div className="metric_tile">
          <div className="metric_tile_value">{summary.incidentCount}</div>
          <div className="metric_tile_label">incidents</div>
        </div>
        <div className="metric_tile">
          <div className="metric_tile_value">{summary.openCount}</div>
          <div className="metric_tile_label">open</div>
        </div>
        <div className="metric_tile">
          <div className="metric_tile_value">{summary.resolvedCount}</div>
          <div className="metric_tile_label">resolved</div>
        </div>
        <div className="metric_tile">
          <div className="metric_tile_value">{summary.remediationAccuracy === null ? '—' : `${Math.round(summary.remediationAccuracy * 100)}%`}</div>
          <div className="metric_tile_label">remediation accuracy</div>
        </div>
      </div>
    </section>
  )
}
