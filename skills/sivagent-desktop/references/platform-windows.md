# Windows setup

Supported base: Windows 10 1809+ according to the current desktop adapter platform documentation.

Install tools with Node.js 22+:

```powershell
npm install -g agent-desktop agent-browser @playwright/cli
agent-browser install
playwright-cli install-browser
sivagent doctor
agent-desktop status
```

Grant only the permissions requested by the official tools. Keep the interactive desktop unlocked for visible physical input. Native secure desktop/UAC surfaces may be unavailable. Use PowerShell/Win32 UI Automation only through documented commands.

The additional Windows-only OpenCode computer-use adapter is optional; do not run two physical input controllers simultaneously.

## SivAgent Computer overlay

The Windows CLI includes a monitor-wide control indicator. Use `sivagent computer start` before visible physical desktop input, `sivagent computer status` to check it, and `sivagent computer stop` when finished. It draws a soft blue frame around each connected monitor and a primary-monitor banner reading “HARNESS / AGENT IS CONTROLLING YOUR COMPUTER” and “SivAgent Computer”. It is a transparent, click-through visual notice only; it does not capture the screen or generate input.
