import { useEffect, useState } from 'react'
import { approveAction, streamInvestigate } from '../api'
import type { Incident, PendingApproval, TraceStep } from '../types'
import TraceStepView from './TraceStepView'

const STATUS_LABEL: Record<Incident['status'], string> = { open: 'open', investigating: 'investigating', resolved: 'resolved' }

function StatusBadge({ status }: { status: Incident['status'] }) {
  return <span className={`badge badge_${status}`}>{STATUS_LABEL[status]}</span>
}

export default function IncidentsPanel({
  apiBase,
  model,
  ollamaHost,
  onSelectService,
}: {
  apiBase: string
  model: string
  ollamaHost: string
  onSelectService: (service: string | null) => void
}) {
  const [incidents, setIncidents] = useState<Incident[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [steps, setSteps] = useState<TraceStep[]>([])
  const [pendingApproval, setPendingApproval] = useState<PendingApproval | undefined>()
  const [investigating, setInvestigating] = useState(false)
  const [approving, setApproving] = useState(false)
  const [approveResult, setApproveResult] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const poll = () => fetch(`${apiBase}/incidents`).then((r) => r.json()).then((d) => !cancelled && setIncidents(d.incidents)).catch(() => {})
    poll()
    const id = setInterval(poll, 2000)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [apiBase])

  const selected = incidents.find((i) => i.id === selectedId)

  function select(incident: Incident) {
    setSelectedId(incident.id)
    setSteps([])
    setPendingApproval(undefined)
    setApproveResult(null)
    setError(null)
    onSelectService(incident.service)
  }

  async function investigate() {
    if (!selected) return
    setInvestigating(true)
    setSteps([])
    setPendingApproval(undefined)
    setApproveResult(null)
    setError(null)
    try {
      await streamInvestigate(
        apiBase,
        selected.id,
        { model, ollamaHost },
        {
          onStep: (step) => setSteps((prev) => [...prev, step]),
          onDone: (data) => setPendingApproval(data.pendingApproval),
          onError: (msg) => setError(msg),
        },
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setInvestigating(false)
    }
  }

  async function approve() {
    if (!selected || !pendingApproval) return
    setApproving(true)
    setError(null)
    try {
      const result = await approveAction(apiBase, selected.id, pendingApproval.tool, pendingApproval.params)
      setApproveResult(result.matchedScenario ? `${result.message} — this was the right fix, metrics should recover.` : `${result.message} — didn't help: wrong remedy for this incident.`)
      setPendingApproval(undefined)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setApproving(false)
    }
  }

  return (
    <section className="panel">
      <h2>Incidents</h2>
      {incidents.length === 0 && <p className="muted">No incidents yet — the anomaly detector will open one as soon as it flags something.</p>}
      <ul className="incidents_list">
        {incidents.map((i) => (
          <li key={i.id} className={i.id === selectedId ? 'incident_selected' : ''} onClick={() => select(i)}>
            <span>
              <strong>{i.service}</strong> <span className="muted mono">tick {i.openedAtTick}</span>
            </span>
            <StatusBadge status={i.status} />
          </li>
        ))}
      </ul>

      {selected && (
        <div className="incident_detail">
          <div className="incident_detail_header">
            <span>
              Investigating <strong>{selected.service}</strong> (peak score {selected.peakScore.toFixed(2)})
            </span>
            <button className="chat_button" disabled={investigating} onClick={investigate}>
              {investigating ? 'investigating…' : 'Investigate'}
            </button>
          </div>

          {error && <p className="chat_error">{error}</p>}

          <div className="trace_steps">
            {steps.map((s, i) => (
              <TraceStepView key={i} step={s} />
            ))}
          </div>

          {pendingApproval && (
            <div className="approval_card">
              <p>
                Agent recommends <strong>{pendingApproval.tool}</strong> on <strong>{selected.service}</strong>
                {pendingApproval.params.replicas ? ` (${pendingApproval.params.replicas} replicas)` : ''}. Nothing has been done yet.
              </p>
              <button className="chat_button" disabled={approving} onClick={approve}>
                {approving ? 'applying…' : 'Approve remediation'}
              </button>
            </div>
          )}

          {approveResult && <p className="muted">{approveResult}</p>}
        </div>
      )}
    </section>
  )
}
