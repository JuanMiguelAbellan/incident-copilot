import { useState } from 'react'
import MetricChart from './components/MetricChart'
import IncidentsPanel from './components/IncidentsPanel'
import SummaryPanel from './components/SummaryPanel'
import type { ServiceName } from './types'

const SERVICES: ServiceName[] = ['payment-api', 'checkout-web', 'inventory-sync']

export default function App() {
  const [apiBase, setApiBase] = useState('http://localhost:3001')
  const [ollamaHost, setOllamaHost] = useState('http://127.0.0.1:11434')
  const [model, setModel] = useState('qwen2.5:3b')
  const [highlightedService, setHighlightedService] = useState<string | null>(null)

  return (
    <div className="app">
      <header className="app_header">
        <h1>Incident Copilot</h1>
        <p>
          A from-scratch isolation forest watches three simulated services. When it flags an anomaly it opens an incident here, and an
          agent with real MCP tools (get_metric_history, get_recent_logs, restart_service, scale_service) can investigate it and
          recommend a fix — restart_service and scale_service refuse to run without a human clicking approve, and only the remedy
          that actually matches the incident's kind does anything. Runs against your own local Ollama: nothing here is sent to a
          hosted model.
        </p>
      </header>

      <div className="config_row">
        <label>
          API
          <input value={apiBase} onChange={(e) => setApiBase(e.target.value)} />
        </label>
        <label>
          Ollama host
          <input value={ollamaHost} onChange={(e) => setOllamaHost(e.target.value)} />
        </label>
        <label>
          Model
          <input value={model} onChange={(e) => setModel(e.target.value)} />
        </label>
      </div>

      <section className="panel">
        <h2>Live fleet</h2>
        <div className="metrics_charts_grid">
          {SERVICES.map((s) => (
            <MetricChart key={s} apiBase={apiBase} service={s} highlighted={s === highlightedService} />
          ))}
        </div>
      </section>

      <IncidentsPanel apiBase={apiBase} model={model} ollamaHost={ollamaHost} onSelectService={setHighlightedService} />

      <SummaryPanel apiBase={apiBase} />
    </div>
  )
}
