# Upstream review and integration notes

Reviewed 2026-12-04. This document is for maintainers; it is not loaded during ordinary agent tasks.

## Vercel Agent Browser
Repository: https://github.com/vercel-labs/agent-browser

Observed in current README/docs:
- Native Rust CLI for AI-agent browser automation.
- Compact accessibility-tree snapshots with refs.
- Skills shipped to match installed CLI version.
- CLI and MCP server available.
- Browser commands include navigation, inspect, interact, wait, capture, network, tabs and frame operations.
- Snapshot deltas (`--delta`) are documented to return a baseline followed by unchanged/incremental changes.
- Chrome/Chromium and browser-specific session routes are documented; exact engine/session support must be probed.

Primary docs:
- https://github.com/vercel-labs/agent-browser
- https://agent-browser.dev/commands
- https://agent-browser.dev/configuration

## Microsoft Playwright CLI
Repository: https://github.com/microsoft/playwright-cli

Observed in current README/docs:
- `@playwright/cli` installs globally; Node.js 20+ required.
- CLI-first workflow is described as more token-efficient than MCP because tool schemas and page data are not always loaded into context.
- Headed browser mode uses `--headed`.
- `type` and `press` are documented; `fill` is faster but SivAgent prefers visible keyboard typing.
- Browser engines/channels documented include Chromium/Chrome, Firefox, WebKit and Edge.
- It has `mousemove`, `mousedown`, `mouseup`, `mousewheel`, and snapshot bounding boxes.
- Persistent and named browser sessions are supported.
- Browser attach supports extension/CDP modes when configured.
- The CLI prints page state and may save full snapshots to `.playwright` files; SivCompact routes command output through a bounded local wrapper.

Primary docs:
- https://github.com/microsoft/playwright-cli
- https://playwright.dev/agent-cli/installation
- https://playwright.dev/agent-cli/configuration
- https://playwright.dev/agent-cli/commands/keyboard-mouse
- https://playwright.dev/agent-cli/capabilities

## Google AI Mode Skill
Repository: https://github.com/PleasePrompto/google-ai-mode-skill

Observed:
- The repo provides a local Claude Code skill that queries Google AI Mode, optimizes query specificity and extracts citations.
- It uses a Python runner with isolated dependencies including Patchright, BeautifulSoup and HTML-to-Markdown, and a persistent Chrome profile.
- Its GitHub repository was archived on 2026-09-10 and is read-only.
- The original skill is described as Claude Code-only. SivAgent implements the high-level research workflow itself using its own browser adapters, and does not copy its selectors or legacy scripts.
- CAPTCHA or region access challenges require user handling; SivAgent does not use stealth, proxy, or CAPTCHA workarounds.

Primary docs:
- https://github.com/PleasePrompto/google-ai-mode-skill
- https://github.com/PleasePrompto/google-ai-mode-skill/blob/main/SKILL.md
- https://github.com/PleasePrompto/google-ai-mode-skill/blob/main/README.md

## Caveman
Repository: https://github.com/JuliusBrussee/caveman

Observed:
- Current README documents compact output, output folding, repeats folding, smaller tool descriptions and local `caveman shrink`.
- Current MCP component offers compression, retrieval, stats and TOON tools.
- The README identifies the project as Apache-2.0 and notes telemetry/privacy settings.
- SivCompact is a separately written, local-only wrapper with similar goals; it does not reuse the Caveman engine.

Primary docs:
- https://github.com/JuliusBrussee/caveman
- https://github.com/JuliusBrussee/caveman/blob/main/mcp/README.md

## Platform desktop base
- Desktop automation is handled by the installed native desktop adapter where available.
- Native accessibility is used for discovery; headed physical input is required for actual visible pointer and keyboard actions.
- Browser DOM automation and native OS input are distinct layers.
