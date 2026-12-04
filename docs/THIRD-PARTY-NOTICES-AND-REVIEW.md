# Integration notes and third-party references

This file is a maintainer record, not part of the agent-facing skill prompt.

SivAgent-Desktop is independently authored orchestration and local compaction code. External tools are installed separately and remain under their own licenses and terms.

- Vercel Agent Desktop: https://github.com/vercel-labs/agent-desktop — Apache-2.0. Cross-platform native desktop accessibility and headed physical input. Use version-matched installed CLI references. `agent-desktop` is not a webpage DOM engine.
- Vercel Agent Browser: https://github.com/vercel-labs/agent-browser — Apache-2.0. CLI browser automation, compact accessibility snapshots/refs, optional snapshot deltas, MCP server. Its full tool surface is not needed for ordinary tasks.
- Microsoft Playwright CLI: https://github.com/microsoft/playwright-cli — Node.js 20+; headed sessions, Chromium/Firefox/WebKit/Edge, persistent sessions, extension/CDP attachment, keyboard and mouse commands. It is useful for browser engine coverage; its web DOM interaction is not automatically physical OS pointer input.
- Google AI Mode research workflow: https://github.com/PleasePrompto/google-ai-mode-skill — MIT, but repository archived Sep. 10, 2026. The upstream skill uses a local Python runner, persistent Chrome profile and Patchright; its selector/script implementation may become stale. SivAgent uses a separately written optional UI workflow, no copied scripts, no anti-detection or CAPTCHA workarounds.
- Caveman token tool: https://github.com/JuliusBrussee/caveman — Apache-2.0 current README; includes compact output and MCP functionality. SivCompact is independently written and does not vendor the engine.

The original browser catalog was supplied by the user. Its entries are recognition hints, not a claim that each browser/version has been validated. See the browser inventory file.

Do not claim exact token savings from the local compactor. It records input/output character counts and rough character-based token estimates, not provider-billed token usage.
