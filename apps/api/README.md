# incident-copilot-api

Ticks [anomaly-detector](../../packages/anomaly-detector)'s synthetic feed, scores every point, opens
an `Incident` when it flags one, and on request spawns [remediation-mcp](../../packages/remediation-mcp)
to run a react-agent-loop agent's investigation.

## Endpoints

- `GET /incidents`, `GET /incidents/:id` — the open/resolved incident list.
- `GET /metrics/:service`, `GET /metrics/summary` — live history for charting, and fleet-wide stats
  including remediation accuracy (how often the applied remedy actually matched the incident).
- `POST /incidents/:id/investigate` (SSE) — runs the agent: `get_metric_history` and `get_recent_logs`
  for the affected service, then a recommendation, surfaced as `pendingApproval` if the agent proposed
  (but didn't execute) `restart_service`/`scale_service`.
- `POST /incidents/:id/actions/approve` — applies a human-approved remediation for real, through
  `remediation-mcp`'s own store, and tells the live feed about it.
- `GET /traces`, `GET /traces/:id` — every investigation's full step-by-step record.

## Design notes

- `DetectionLoop` ([detectionLoop.ts](src/detectionLoop.ts)) owns the one live feed for the whole
  process — ticking it, scoring it, and opening/resolving incidents — and is the single place that
  knows when a confirmed remediation should decay an incident's effect.
- A fresh `remediation-mcp` subprocess is spawned per investigation, seeded beforehand with that
  service's current metric history ([worldGateway.ts](src/worldGateway.ts)) — same per-request
  subprocess lifecycle as agent-control-tower's `connectMcpServers`.
- The SSE routes write their response head through `reply.raw` directly, which bypasses Fastify's
  normal header pipeline and silently drops the CORS header `@fastify/cors` would otherwise queue —
  handled from the start here (see `sseHeaders` in [server.ts](src/server.ts)) after hitting the same
  bug for real in agent-control-tower.

```bash
npm install
npm run build   # also needed by sibling packages this app imports at runtime
npm test        # 16 tests, including a real remediation-mcp subprocess
npm run typecheck
npm start       # --port (default 3001), --file (persist incidents/traces), --state-file
```
