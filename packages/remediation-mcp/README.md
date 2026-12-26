# remediation-mcp

An MCP server over a simulated service fleet. Everything is read-only except the two remediation
tools, which follow the same safety pattern as [mcp-write-safe](https://github.com/JuanMiguelAbellan/mcp-write-safe):
destructive actions refuse to run without `confirm: true`, explaining what they would do instead.

## Tools

- `get_metric_history`, `get_recent_logs`, `list_services`, `list_actions` — read-only.
- `restart_service` — clears a stuck process or a bad deploy. Does nothing for a capacity problem.
- `scale_service` — adds capacity. Does nothing for a stuck process or a bad deploy.

Both destructive tools are accepted and applied even when they're the wrong remedy for what's
actually wrong — this server doesn't know the ground truth any more than a real one would, and
rejecting the "wrong" one would hide the whole point of an agent getting to make (and learn from) that
mistake. Whether a remedy helped shows up in the metrics afterwards, not in the tool's own response.

Logs are synthesized from metric thresholds only (`logLines.ts`) — never from which scenario is
actually running — so an agent reading them has to diagnose from symptoms, the same as it would from a
real log tail.

Persists its metric snapshot, replica counts and action log as one JSON file
([store.ts](src/store.ts)), same pattern as mcp-write-safe's `TaskStore`.

```bash
npm install
npm test        # 19 tests, including a real MCP client/server round trip over an in-memory transport
npm run typecheck
```
