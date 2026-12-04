# SivCompact: automatic context compression

SivCompact runs locally and has no telemetry or cloud dependency. It is designed to reduce verbose command output before the output enters model context.

## Automatic behavior

For terminal/browser/desktop commands, prefer:

```bash
sivagent run -- agent-browser snapshot -i
sivagent run -- playwright-cli snapshot
sivagent run -- agent-desktop status
sivagent run -- npm test
```

The wrapper:
- executes the command without enabling a shell, including Windows `.cmd` shims;
- captures stdout and stderr locally and preserves the child's exit code;
- classifies JSON, logs, snapshots, search output, diffs and plain text;
- removes duplicate/noisy lines and keeps high-signal evidence within the requested character budget;
- writes compact content to stdout and wrapper diagnostics/recovery handles to stderr;
- stores no content when secret-like strings are detected and redacts private-key blocks plus common credential formats;
- retains safe originals temporarily for recovery (12 hours, at most 100 files and 50 MiB);
- records only aggregate local counts and sizes.

Secret detection is best-effort. Do not use the wrapper as a guarantee that arbitrary credentials or private content are safe to print.

## When to use raw output

Use `sivagent run --raw -- ...` for exact source files, full patches, full user-requested test logs, or data where omission would be unacceptable.

## Recovery

```bash
sivagent recover <handle>
sivagent recover <handle> --query "timeout" --budget 3000
sivagent stats
sivagent compact --budget 6000 < large-output.txt
```

If compact output omits a detail, recover only the relevant section with `--query`; query results use the default budget unless overridden. Full recovery is unbounded unless `--budget` is supplied, so use it only when the task truly requires exact complete output.

## Tool boundary

SivCompact can compress outputs from commands it executes. It cannot retroactively intercept a result that an agent host has already delivered through an unrelated MCP tool, built-in browser tool, or native file reader. Therefore, routine browser automation should use the CLI wrapper path, not unbounded direct MCP outputs. If a direct tool is necessary, request its smallest useful output at the source.

## Token estimates

Character/4 is a rough estimate only; do not report it as exact provider token counts. Compression is content-type dependent and may omit details. Recovery handles are local and temporary, not durable app memory.
