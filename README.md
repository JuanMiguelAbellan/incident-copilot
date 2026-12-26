# Incident Copilot

An on-call agent. A from-scratch isolation forest watches three simulated services' metrics. When it
flags a sustained anomaly, it opens an incident. An agent (react-agent-loop, over real MCP tools) can
then investigate — read the metric history and the logs, form a diagnosis, and recommend a fix. The
two destructive tools, `restart_service` and `scale_service`, refuse to run without a human clicking
approve, and even approved, only the remedy that actually matches the incident's kind does anything:
restarting fixes a stuck process, scaling fixes a capacity problem, and applying the wrong one changes
nothing, which the metrics then show.

No hosted inference: the chat runs against the visitor's own local Ollama.

## Packages

- [anomaly-detector](packages/anomaly-detector) — the isolation forest, a synthetic multi-service metrics
  feed with injectable incident scenarios, and a sliding-window detector tuned and measured against it
  (precision/recall/detection-latency, with a bootstrap CI, same method as rag-eval and agent-eval).
- [remediation-mcp](packages/remediation-mcp) — an MCP server over the simulated fleet: read-only metric
  history and synthesized logs, plus the two confirm-gated remediation tools.
- [mcp-agent-bridge](packages/mcp-agent-bridge) — connects a react-agent-loop agent to a real MCP server
  (vendored from [agent-control-tower](https://github.com/JuanMiguelAbellan/agent-control-tower), see its
  own README for why).

## Apps

- [api](apps/api) — ticks the live feed, runs the detector, opens/resolves incidents, and on request runs
  the agent's investigation and a human-approved remediation over SSE.
- [web](apps/web) — the dashboard: live per-service charts, the incident list, the investigation trace,
  and the approve button.

## Running it

```bash
npm install
npm run build        # builds the packages the apps depend on
npm test              # 66 tests across every package and app
npm run typecheck
```

Then, in two terminals:

```bash
npm --prefix apps/api start
```
```bash
npm --prefix apps/web run dev
```

The dashboard defaults to `http://localhost:3001` for the API and `http://127.0.0.1:11434` for Ollama —
both editable in the page itself.

## Design notes

- **The synthetic incidents are multi-feature on purpose.** The isolation forest splits on a random
  feature at every node, so a scenario that only moves one of the three metrics is hard to separate
  from noise — exactly what a first version of this did, and the detector's own recall sat at 7%
  until the scenarios were corrected to also nudge the other two metrics, the way a real incident does
  (a CPU runaway drags latency up with it; a timeout storm spikes errors and latency together).
- **The logs never say which scenario is running.** `remediation-mcp`'s `get_recent_logs` synthesizes
  lines from thresholds on cpu/latency/errors only, never from the scenario's own label, so the agent
  has to diagnose from symptoms, not read the answer off a hidden field.
- **Wrong remedy, no effect, on purpose.** `scale_service` on a stuck process, or `restart_service` on
  a pure capacity problem, is accepted and applied, and does nothing — the live feed only decays a
  scenario's effect when the matching remedy was the one actually used.
- **A new random incident, not just a scripted one.** The feed also injects an occasional incident on a
  random service at a small per-tick chance, so a dashboard left open for a while keeps producing new
  ones instead of going quiet forever after its first scenario ends.
- **No hosted Postgres, no 24/7 inference** — JSON-file persistence (same pattern as mcp-write-safe and
  agent-control-tower) and the model is the visitor's own local Ollama, consistent with the cost
  constraints the rest of this portfolio was built under.

## Stack

TypeScript, Fastify, React, Vite, Server-Sent Events, MCP (Model Context Protocol), Ollama, npm
workspaces, Node's built-in test runner, Vitest.
