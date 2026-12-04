# macOS setup

Supported base: macOS 13+ according to the current desktop adapter platform documentation.

Install tools with Node.js 22+:

```bash
npm install -g agent-desktop agent-browser @playwright/cli
agent-browser install
playwright-cli install-browser
sivagent doctor
agent-desktop status
agent-desktop permissions --guide
```

Grant Accessibility permission to the terminal/agent process that launches the desktop adapter. Grant screen-recording permission only if the selected visual fallback requires it. Keep the session unlocked for visible physical input. Safari automation is separate from Playwright's WebKit engine.
