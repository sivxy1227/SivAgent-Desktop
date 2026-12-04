# agent-browser workflow

Use for supported browser sessions where compact snapshots and low-token interaction matter.

## Install and initialize

```bash
npm install -g agent-browser
agent-browser install
agent-browser --help
agent-browser skills get core
```

Prefer the installed CLI's own matching skill/reference files. Do not load its full reference on every task.

## Preferred loop

```bash
agent-browser open https://example.com
agent-browser snapshot -i
agent-browser get url
```

Use interactive-only snapshots and targeted `get` / `is` commands. If the installed version supports snapshot deltas, use `snapshot --delta` to return unchanged or incremental structural changes rather than repeating the entire tree.

## Rules

- Use the browser CLI for page inspection and compact state.
- Preserve element refs exactly; refs are document/session scoped.
- After navigation or a structural change, refresh the relevant snapshot.
- Do not assume a DOM `click`, `fill`, `set`, or `eval` visibly moves the OS cursor or types through the physical keyboard.
- For this user's visible-interaction default, use the desktop physical-input layer for visible clicks and typing.
- Route output through `sivagent run -- agent-browser ...` for automatic compaction.
- Use the direct MCP server only for workflows that benefit from persistent structured tool context; routine tasks should use CLI to keep tool schemas out of the context.
