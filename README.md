<div align="center">

# SivAgent-Desktop

**Visible desktop + browser automation skill for AI coding agents — verified to cut noisy command output by ~95% (SivCompact sample).**

*A cross-platform Agent Skill that lets agents see, point, click, and type like a human — with accessibility-first discovery, local learning, and compact output.*

[![Release](https://img.shields.io/github/v/release/sivxy1227/SivAgent-Desktop?display_name=tag&style=for-the-badge)](https://github.com/sivxy1227/SivAgent-Desktop/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-2ea44f?style=for-the-badge)](./LICENSE)
[![Node](https://img.shields.io/badge/Node-%3E%3D22-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS-0A66C2?style=for-the-badge)](#platforms)

<br/>

[Install](#quick-install) · [Supported Agents](#supported-agents) · [How It Works](#how-it-works) · [SivAgent Computer](#sivagent-computer-windows-indicator) · [Safety](#safety--boundaries) · [Docs](#documentation)

</div>

---

## Why SivAgent-Desktop

Most agent "computer use" is either invisible, screenshot-heavy, or brittle. SivAgent-Desktop is built around a different default:

- **Visible by default** — real pointer movement and real keyboard events on the user's desktop.
- **Accessibility-first** — prefer semantic trees, roles, names, and DOM snapshots over pixel guessing.
- **Low-noise context** — verbose command output is compacted locally before it floods the model (typically ~40%+ fewer command-output tokens on noisy logs; varies by task).
- **Learns locally** — reusable app/browser facts are stored on your machine, not re-researched every run.
- **Multi-agent** — one skill package, installable across major coding agents.

## Core capabilities

| Capability | What it does |
|---|---|
| 🖥️ Native desktop control | Drive apps through `agent-desktop` (accessibility, status, native interactions). |
| 🌐 Browser automation | Page work via `agent-browser` and `playwright-cli` (snapshots, refs, sessions, tests). |
| 👁️ Visible physical input | Smooth OS pointer movement + real key events for headed desktop sessions. |
| 🧭 Engine-aware routing | Routes by browser family: Blink, Gecko, WebKit, Goanna, QtWebEngine, Trident, Electron/WebView, text browsers. |
| 🧠 Local app learning | Persistent non-sensitive profiles for apps/browsers (no passwords, cookies, tokens, screenshots). |
| 🗜️ SivCompact | Local output filtering, recovery handles, and usage stats — typically cuts noisy command-output tokens by ~40%+ (varies by task), no remote compression service. |
| 🔵 SivAgent Computer indicator | Windows-wide, click-through "agent is controlling your computer" overlay with a 15-minute lease. |
| 🔌 Portable skill layout | Standard `skills/sivagent-desktop/SKILL.md` + references/schemas, ready to pull into agent skill dirs. |

## Supported agents

SivAgent-Desktop ships an installer that targets these agent skill locations out of the box:

| Agent | Install target | Status |
|---|---|---|
| OpenCode | `~/.config/opencode/skills/sivagent-desktop` | ✅ supported (+ optional auto-indicator plugin) |
| OpenClaw | `~/.openclaw/skills/sivagent-desktop` | ✅ supported |
| Claude Code | `~/.claude/skills/sivagent-desktop` | ✅ supported |
| Codex | `~/.codex/skills/sivagent-desktop` (or `$CODEX_HOME/skills`) | ✅ supported |
| Cursor | `~/.cursor/skills/sivagent-desktop` | ✅ supported |
| Hermes | `~/.hermes/skills/sivagent-desktop` | ✅ supported |
| Other Agent Skills-compatible agents | `~/.agents/skills/sivagent-desktop` | ✅ shared layout |

> The skill itself is plain Markdown + references, so any agent that reads `SKILL.md` skill folders can use it.

## Quick install

### 1) Clone (pullable)

```bash
git clone https://github.com/sivxy1227/SivAgent-Desktop.git
cd SivAgent-Desktop
```

### 2) Install the skill

**Windows (PowerShell)**

```powershell
# Skill only (safe, no global tool installs)
.\scripts\install.ps1 -Agents all

# Skill + desktop/browser CLIs
.\scripts\install.ps1 -Agents all -InstallTools
```

**macOS (Terminal)**

```bash
chmod +x ./scripts/install.sh
# Skill only
./scripts/install.sh --agents all

# Skill + desktop/browser CLIs
./scripts/install.sh --agents all --install-tools
```

Install a single agent by name:

```powershell
.\scripts\install.ps1 -Agents opencode
```

```bash
./scripts/install.sh --agents claude-code,codex,cursor
```

**Requirements for tool install (`-InstallTools` / `--install-tools`):** Node.js 22+ and npm.  
The tool install pulls `agent-desktop`, `agent-browser`, `@playwright/cli`, and the local `sivagent` wrapper.

## How it works

```text
Agent
  └─ reads skills/sivagent-desktop/SKILL.md
       ├─ routes browser work  -> agent-browser / playwright-cli
       ├─ routes desktop work  -> agent-desktop (visible physical input)
       ├─ compacts noisy output -> sivagent run / sivagent compact (SivCompact)
       └─ remembers app facts  -> %LOCALAPPDATA%\SivAgent-Desktop (or ~/Library/...)
```

### Browser routing

- **agent-browser** — compact interactive snapshots, ref-based inspection, delta snapshots, supported CDP sessions.
- **playwright-cli** — headed browser sessions, multi-engine, extension/CDP attach, browser tests, keyboard/coordinate input.
- **agent-desktop** — native browser chrome, OS dialogs, and actual visible OS pointer/keyboard movement.

Only one browser controller should own a given browser session at a time.

### Automatic compact output

Run verbose local commands through the wrapper so output is compressed before it hits model context:

```bash
sivagent run -- agent-browser snapshot -i
sivagent run -- playwright-cli snapshot
sivagent run -- agent-desktop status
sivagent run -- npm test
```

SivCompact compacts locally (no remote service), typically cutting noisy command-output tokens by ~40%+ (varies by task/output), and may return a recovery handle:

```bash
sivagent recover <handle> --query "needed text" --budget 3000
```

## SivAgent Computer (Windows indicator)

When an agent starts visible physical desktop control on Windows, it should bracket the session:

```powershell
sivagent computer start
# ...visible desktop actions...
sivagent computer stop
```

- Shows a click-through, always-on-top blue monitor frame + **“HARNESS / AGENT IS CONTROLLING YOUR COMPUTER — SivAgent Computer”** banner.
- Holds a 15-minute lease; refresh with `sivagent computer heartbeat` on long sessions.
- `sivagent computer status` reports state (including stale lease).
- The overlay is a visual indicator only — it does **not** capture the screen, record input, or control mouse/keyboard.
- On OpenCode (Windows), the installer also drops an auto-indicator plugin that starts/heartbeats/stops around desktop/computer tool calls.

## Persistent local learning

Default data root:

- Windows: `%LOCALAPPDATA%\SivAgent-Desktop`
- macOS: `~/Library/Application Support/SivAgent-Desktop`

Override with `SIVAGENT_HOME`. Profiles store reusable non-sensitive facts only — never passwords, cookies, tokens, clipboard history, or screenshots.

## Safety & boundaries

- A browser DOM click is **not** the same as moving the real OS cursor; visible physical desktop actions use the desktop adapter.
- The skill does **not** bypass CAPTCHA, sign-in, paywalls, or security prompts — the user handles those.
- Screenshot/observe minimally; verify with targeted state/URL/title checks.
- AI model inference still consumes tokens. SivCompact reduces noisy command output; it does not make model usage zero.
- Third-party components and notices: [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md).

## Verify

```bash
sivagent status
sivagent doctor
sivagent stats
node ./scripts/verify.mjs
npm test
```

The verifier checks package structure, synchronized schemas, unique browser records, and CLI smoke tests. `npm test` covers compaction, recovery, redaction, exit codes, and argument handling. Physical mouse/keyboard behavior is validated on a real desktop, not by unit tests.

## Verified diagnostics (2026-12-04)

Measured on Windows (Node v24.21.0) from a clean clone of this repo:

| Check | Command | Result |
|---|---|---|
| Unit/regression tests | `npm ci && npm test` | **17 pass, 3 skip, 0 fail** (20 tests; 3 Windows overlay tests skipped in this non-interactive run) |
| Package/CLI verification | `node ./scripts/verify.mjs` | **OK** — 22 required files/schemas synced, 88 unique browsers, CLI status/help smoke passed |
| SivCompact output reduction (live sample) | noisy 200-line build log piped to `node ./scripts/sivagent.mjs compact --budget 1200` | **23,848 → 1,200 chars** (`~5,962 → 300` tokens reported by CLI), **~95% less noisy command output** |

**How the compaction sample was tested**
1. Generated a noisy 200-line log (repeated INFO lines + one ERROR stack + one WARN).
2. Piped it through `sivagent compact --budget 1200`.
3. Compared input size vs compacted output size and recorded the CLI's reported char/token counts.

> Note: 95% is this measured noisy-log sample at a 1200-char budget. Real savings vary by task and output shape. Overlay physical-input tests require a real interactive Windows desktop.

## Project structure

```text
.
├── skills/
│   └── sivagent-desktop/        # the portable skill (SKILL.md + references + schemas)
├── scripts/                     # install.ps1/install.sh, sivagent CLI, verify, overlay
├── integrations/                # OpenCode plugin, MCP examples, always-on rule
├── schemas/                     # app profile / browser inventory schemas
├── docs/                        # upstream review & third-party notes
├── tests/                       # node --test suite
├── THIRD_PARTY_NOTICES.md
└── LICENSE
```

## Documentation

- [`skills/sivagent-desktop/SKILL.md`](./skills/sivagent-desktop/SKILL.md) — the skill entrypoint
- [`skills/sivagent-desktop/references/`](./skills/sivagent-desktop/references/) — routing, browser, desktop, learning, security, platform notes
- [`integrations/always-on-rule.md`](./integrations/always-on-rule.md) — optional always-on agent instruction
- [`integrations/claude-codex-mcp.md`](./integrations/claude-codex-mcp.md) — MCP integration notes
- [`docs/`](./docs/) — review notes

## Contributing

Issues and PRs welcome. Keep changes small, verify with `npm test`, and never commit secrets or local app-profile data.

## License

[MIT](./LICENSE) © 2026 sivxy1227







