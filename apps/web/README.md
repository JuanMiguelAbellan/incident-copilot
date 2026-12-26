# incident-copilot-web

The dashboard for [incident-copilot-api](../api): live per-service metric charts, the incident list,
an investigation's step-by-step trace streamed live, and the approve button for whatever remediation
the agent recommended.

## Panels

- **Live fleet** — a small chart per service (cpu, p99 latency, error rate, each normalized to its own
  range), highlighted when that service has an incident selected below.
- **Incidents** — every incident, click one to select it, "Investigate" streams the agent's
  diagnosis live; if it recommended a destructive remediation without confirming it, an "Approve
  remediation" button appears, with the result (did it actually help) after clicking.
- **Fleet summary** — incident counts and the measured remediation accuracy (how often the applied
  remedy matched what the incident actually needed).

## Running it

```bash
npm install
npm run typecheck
npm test        # 6 tests: the hand-rolled SSE parser and the incidents panel's investigate/approve flow
npm run dev     # expects incident-copilot-api on VITE's default http://localhost:3001
npm run build
```

Same design note as [agent-control-tower](https://github.com/JuanMiguelAbellan/agent-control-tower)'s
dashboard: no `EventSource` (it can't send a POST body), so `src/api.ts` parses `event:`/`data:` frames
from the raw response stream by hand.
