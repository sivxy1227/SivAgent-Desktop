# Playwright CLI workflow

Use for headed browsing, cross-engine tests, browser attachment, persistent named sessions and coordinate-driven page interactions.

## Install

Node.js 22+ is required by SivAgent because current `agent-browser` releases require it, even though individual other adapters may support older runtimes.

```bash
npm install -g @playwright/cli@latest
playwright-cli --help
playwright-cli install-browser
```

Do not install its separate agent skill by default; SivAgent already provides the orchestration rules. Use `playwright-cli --help <command>` for the exact command syntax of the installed version.

## Headed visible session

```bash
playwright-cli -s=sivagent-main open https://example.com --headed --persistent
playwright-cli -s=sivagent-main snapshot
```

`--headed` shows the browser. Named sessions keep separate browser state. Attach to an existing browser only through a supported extension/CDP option; do not launch a duplicate profile when the user wants the already-open browser.

## Snapshot and coordinate mode

Use compact snapshots and refs for semantic target discovery. Use `snapshot --boxes` where supported to retrieve viewport-relative element rectangles without reading coordinates from a screenshot. Use `mousemove`, `mousedown`, `mouseup` and `mousewheel` only when coordinate-level browser interaction is required.

## Visible typing and clicking

- `type` emits keyboard input into the focused page element.
- `fill` replaces field contents and is faster, but does not satisfy visible character-by-character typing preference. Avoid it by default.
- Locator `click` is a browser protocol action; it is not proof the real OS cursor physically moved.
- For true physical pointer visibility, move/click through `agent-desktop --headed` after locating the target.
- If `playwright-cli` runs headed and the user is explicitly happy with visible browser-simulated input rather than OS-level cursor movement, use `type` and `mousemove` commands.

## Output minimization

- Commands usually produce a small state snapshot, and large snapshots may be saved to `.playwright` files.
- Do not read the whole saved snapshot file by default. Request or extract only the relevant section.
- Use named sessions; don't open multiple sessions for the same workflow.
- Close the session when done unless the user wants it left open.
- Route CLI output through `sivagent run -- playwright-cli ...`.

## Browser engine selector

Current CLI docs describe Chrome/Chromium, Firefox, WebKit and Edge channels. Playwright WebKit is an engine build, not the installed Safari application. Browser-specific attach and profile behavior varies by version.
