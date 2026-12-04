# Third-party notices and dependencies

SivAgent-Desktop is an original orchestration package and skill authored for the user's requested workflow. The agent-facing skill text is written for this package. It invokes the following independently maintained tools when installed; no upstream source code is redistributed in this package.

## Runtime tools

- cross-spawn — https://github.com/moxystudio/node-cross-spawn — MIT. Installed as an npm dependency to preserve Windows `.cmd`/`.bat` arguments without enabling a shell.
- Vercel Agent Desktop — https://github.com/vercel-labs/agent-desktop — Apache-2.0.
- Vercel Agent Browser — https://github.com/vercel-labs/agent-browser — Apache-2.0.
- Microsoft Playwright CLI — https://github.com/microsoft/playwright-cli — see its repository/package license (Apache-2.0 for Playwright project).
- The optional Google AI Mode procedure is an independently written workflow based on publicly documented behavior and the reference project's described flow. The PleasePrompto repository is MIT-licensed and was archived on September 10, 2026; SivAgent does not copy or execute its archived scripts.
- Caveman (Julius Brussee) — https://github.com/JuliusBrussee/caveman — Apache-2.0. SivAgent's built-in SivCompact is a separately written local output compactor; it does not vendor Caveman code or automatically install its runtime.

## Attribution and branding

SivAgent-Desktop is not an official product of Vercel, Microsoft, Google, PleasePrompto, Julius Brussee, or the maintainers of the listed tools. Product names are used only to identify compatible external dependencies. Their trademarks remain with their respective owners.

## Privacy note

SivAgent's own CLI wrapper is local-only and does not send data to a remote compression service. The wrapper caches safe command output temporarily to provide recovery handles; outputs matching secret patterns are not cached. Third-party tools may have their own telemetry and browser-profile behavior. Review their current documentation and configuration before enabling them.
