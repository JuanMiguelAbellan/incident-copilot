# mcp-agent-bridge

Connects a `react-agent-loop` agent to a real MCP server over stdio: lists its tools, wraps each as a
`Tool`, and converts JSON Schema into the plain-text parameter hints the agent needs.

Same package as the one in [agent-control-tower](https://github.com/JuanMiguelAbellan/agent-control-tower/tree/main/packages/mcp-agent-bridge),
vendored here rather than published to npm or pulled in as a git dependency on a monorepo subdirectory
(npm doesn't resolve those cleanly). Kept in sync by hand; it's small and has had no changes since.
