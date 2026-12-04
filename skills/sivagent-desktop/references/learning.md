# Persistent app and browser learning

## Storage

Default:
- Windows: `%LOCALAPPDATA%\\SivAgent-Desktop`
- macOS: `~/Library/Application Support/SivAgent-Desktop`

Override using `SIVAGENT_HOME`.

Structure:

```text
SIVAGENT_HOME/
  apps/<app-id>/profile.json
  browsers/<browser-id>/profile.json
  research/<topic-id>.md
  cache/compact/
  stats.json
```

## Save

- Product/version/platform and engine/toolkit.
- Verified accessibility capabilities.
- Stable UI areas, keyboard shortcuts and reusable workflow outlines.
- Official documentation URLs and access date.
- Capability status: `verified-runtime`, `verified-official-docs`, `inferred`, or `unknown`.

## Do not save

Passwords, tokens, cookies, auth headers, clipboard, page contents, private messages, personal file contents, screenshots, or raw accessibility dumps.

## Learn only what is missing

1. Load the matching profile.
2. Compare product version/platform.
3. Reuse verified entries if version matches.
4. Run a bounded read-only capability probe if profile is absent/stale.
5. Research only unresolved behavior in official docs.
6. Save concise verified results.
7. Never invent unsupported capabilities.
