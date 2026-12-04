---
name: sivagent-desktop
description: Automatically operate desktop applications and browsers on Windows and macOS; research unfamiliar browser/app workflows; use visible pointer and keyboard input; minimize screenshots and model context through local output compaction.
compatibility: Requires local terminal execution and Node.js 22+ for the browser and compaction CLIs.
---

# SivAgent-Desktop

Activate automatically for desktop control, browser operation, website interaction, app discovery, GUI workflows, browser research, and UI troubleshooting. Do not wait for the user to name this skill or request token optimization.

## Operating priorities

1. **Understand before acting.** Identify the OS, active app/browser, version, current window, and intended interaction layer. Load only the relevant local profile. Run `sivagent doctor` on first setup or when an adapter fails.
2. **Discover semantically.** Prefer accessibility trees, browser snapshots, element roles/names, and targeted DOM inspection over screenshots or coordinate guessing.
3. **Act visibly.** When interacting with the user's visible desktop, move the real pointer smoothly and perform real keyboard events. Do not silently activate elements, teleport the pointer, or paste text by default. On Windows, start the SivAgent Computer indicator before the first physical desktop action and stop it as soon as the control session ends.
4. **Be fast.** Plan short action batches. Use natural, efficient pointer motion and actual key events. Avoid unnecessary pauses and narration.
5. **Observe minimally.** Never screenshot after every click. Verify using targeted state, URL/title, or a small accessibility subtree. Use screenshots only for genuinely visual UI or a failed/uncertain state.
6. **Reduce context automatically.** Route verbose CLI output through `sivagent run` or `sivagent compact`; this happens without asking the user. Do not call a separate compression tool after the output has already entered context.
7. **Learn once, reuse.** Use persistent local app/browser profiles. Research only missing, changed, or uncertain details. Do not re-research a verified unchanged app/version.
8. **Be honest.** Mark untested browser/app capabilities unknown. Do not claim universal support merely because an entry exists in the browser catalog.

## Staying current

The installer puts `sivagent` on PATH and enables automatic updates. At the start of a session, run:

```bash
sivagent update --quiet
```

It exits quietly when offline or when no release is newer. `sivagent run` and `sivagent computer` also refresh in the background at most once a day. Use `sivagent update --check` to inspect the channel, and `SIVAGENT_AUTO_UPDATE=0` to disable background checks. Updates replace every installed skill copy automatically; if `sivagent` is missing, reinstall with `scripts/install.ps1` or `scripts/install.sh`.

## Automatic command routing

Use the local `sivagent` command wrapper for verbose command execution:

```bash
sivagent run -- agent-browser snapshot -i
sivagent run -- playwright-cli snapshot
sivagent run -- agent-desktop status
```

The wrapper executes the command locally without enabling a shell, compresses verbose output before it reaches the model, and returns a short recovery handle if safe caching is possible. Diagnostics go to stderr so stdout remains usable by scripts. Use `sivagent recover <handle> --query "needed text" --budget 3000` when a detail omitted from the compact result becomes necessary; avoid unbounded recovery.

Do not use direct MCP tools for routine browser inspection when a CLI path is available; direct MCP outputs cannot be intercepted by the local output wrapper. Use MCP only when the task genuinely benefits from structured long-running tool sessions and its output is already bounded.

Use `sivagent run --raw -- <command> ...` only when complete output is required, e.g. source files, exact code, or a full test report requested by the user.

## Browser engine selection

Read `references/browser-router.md` and the relevant catalog entry only when needed.

- **agent-browser:** preferred for supported Chromium/CDP sessions, existing browser attachment, compact interactive snapshots, snapshot deltas, and targeted page extraction.
- **playwright-cli:** preferred for headed browser sessions, Chrome/Edge/Firefox/WebKit selection, extension attach, browser-specific tests, persistent sessions, and coordinate-level browser mouse/keyboard actions.
- **agent-desktop:** preferred for native browser chrome, OS dialogs, app menus, and actual visible OS pointer/keyboard control.
- **Google AI Mode research:** optional research workflow when a Google AI Mode entry is available. Use `references/google-ai-mode.md`.

Never run two automation controllers against the same browser session at once. Use one primary controller per session.

## Visible physical interaction (default)

On Windows, bracket every visible physical desktop-control session with the indicator lifecycle:

```powershell
sivagent computer start
# perform the approved visible desktop-control task
sivagent computer stop
```

Start it before the first physical mouse or keyboard action and do not act until the start command reports an active process. Keep it visible for the whole control session, including short pauses between actions. The overlay holds a 15-minute lease: run `sivagent computer heartbeat` during control sessions longer than about ten minutes, and treat a missing overlay as a reason to check `status` before continuing. Treat start/stop as a finally-style lifecycle: stop it immediately after control ends, and also when abandoning a task after an error or unexpected focus change. Do not start it for browser-only DOM automation that does not control the visible OS desktop. The overlay is a status indicator, not a permission substitute or an emergency-stop mechanism. Check `sivagent computer status` if its state is unclear.

- Start browser sessions headed when the user expects to watch them.
- Use accessibility or DOM snapshots to locate controls, but use the physical desktop interaction layer for actual visible desktop actions.
- Move the actual OS pointer to the target before clicking. Use a smooth, visible path; do not jump directly to the target.
- Type with real key events. Prefer character-by-character typing or the platform's headed type command. Do not use clipboard paste, `fill`, DOM assignment, or silent accessibility value-setting unless the user explicitly requests speed over visible typing.
- A Playwright/agent-browser DOM click is not automatically a physical OS cursor movement. Do not describe it as one.
- If the installed adapter cannot provide visible physical input on the current OS, explain the limitation and ask before switching to invisible interaction.

## Efficient observation loop

1. Get one compact summary: active window, app/browser and version if available.
2. For desktop apps, get an interactive skeleton; inspect only the relevant subtree.
3. For web pages, get an interactive-only snapshot or compact accessibility tree.
4. Plan a short sequence and reuse still-valid references. Recompute coordinates after scrolling, resizing, zoom changes, navigation, or monitor/DPI changes.
5. Confirm the foreground window and focused field immediately before each visible input batch. Stop on ambiguity or unexpected focus/window changes.
6. Perform visible input in small safe batches. Obtain approval immediately before consequential submission or destructive actions, not merely at the start of a long workflow.
7. Verify the expected outcome with a targeted element/state/URL/title check; a successful input command alone is not proof the action worked.
8. Re-snapshot only after navigation, significant layout change, stale references, dialogs, or unexpected results.
9. Return only the outcome and important exceptions, and stop any active control indicator.

## Persistent learning

Use `references/learning.md` and `schemas/app-profile.schema.json`.

Default data root:
- Windows: `%LOCALAPPDATA%\\SivAgent-Desktop`
- macOS: `~/Library/Application Support/SivAgent-Desktop`

Store reusable app/browser facts, version-specific UI patterns, verified shortcuts, capability probes, and official documentation references. Never store passwords, cookies, session tokens, clipboard history, private page contents, raw accessibility dumps, or screenshots by default.

## Research rules

- Check the local profile first.
- Research official documentation only for missing details, version changes, or observed mismatches.
- Use `references/google-ai-mode.md` for the optional Google AI Mode flow.
- Verify key claims against original sources when necessary; AI summaries are research leads, not authoritative proof.
- Never bypass a CAPTCHA, sign-in, permission prompt, paywall, or security control. Ask the user to handle legitimate verification.

## Progressive disclosure

Load only the one reference that fits the task:

- `references/browser-router.md` — browser tool selection and engine families
- `references/agent-browser.md` — compact browser workflow
- `references/playwright-cli.md` — headed browser sessions and commands
- `references/google-ai-mode.md` — AI Mode research
- `references/sivcompact.md` — automatic token/output compression
- `references/desktop-physical-input.md` — visible desktop control
- `references/learning.md` — persistent app/browser profiles
- `references/platform-windows.md` / `references/platform-macos.md` — OS setup
- `references/agent-compatibility.md` — multi-agent installation
- `references/security.md` — privacy and safe operation
