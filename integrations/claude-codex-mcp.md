# Optional MCP configuration

For low-context routine browser work, SivAgent prefers CLI calls through `sivagent run`. Use MCP only when you need a structured persistent session.

Claude Code:
```bash
claude mcp add --scope user agent-desktop -- agent-desktop mcp
claude mcp add --scope user agent-browser -- agent-browser mcp
```

Codex:
```bash
codex mcp add agent-desktop -- agent-desktop mcp
codex mcp add agent-browser -- agent-browser mcp
```

OpenCode:
```bash
opencode mcp add agent-desktop -- agent-desktop mcp
opencode mcp add agent-browser -- agent-browser mcp
```

MCP outputs cannot be pre-compressed by SivCompact after they have already reached the model. Keep tool output bounded at the source.
