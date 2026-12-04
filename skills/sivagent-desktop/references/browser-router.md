# Browser routing

## One controller per session

Never attach multiple automation controllers to the same live browser profile/session simultaneously. Choose a primary controller, then use the other only after detaching/closing the first.

## Selection policy

| Situation | Primary controller | Why |
|---|---|---|
| Existing supported Chrome/Chromium session; compact page inspection | `agent-browser` | Interactive-only snapshots, refs, deltas, CDP connection |
| Existing browser via supported extension/CDP attach | `playwright-cli` or `agent-browser` | Avoid opening a duplicate profile |
| Cross-engine browser tests | `playwright-cli` | Chromium, Firefox and WebKit engine support |
| Headed browser work where user watches | `playwright-cli --headed` plus desktop physical input for actual OS cursor | Visible browser and headed mouse/keyboard; desktop adapter supplies real OS pointer |
| Browser chrome, tab strip, native menus, file chooser, downloads UI | `agent-desktop --headed` | Native desktop surfaces |
| Web DOM inspection, forms, links, page navigation | `agent-browser` or `playwright-cli` | Browser-specific DOM/accessibility data |
| Visual canvas, maps, inaccessible widgets | `playwright-cli` coordinate/screenshot path plus physical desktop input as needed | Visual fallback |
| Google AI Mode research | persistent headed Playwright session or attached supported browser | Reuse session and collect cited answer/source URLs |
| Legacy/unsupported browser | native accessibility + physical desktop input | Do not assume a Chromium or Firefox protocol works |

## Engine-family routing

The inventory in `schemas/browser-inventory.json` preserves the user's supplied browser list. Match the *installed product and version* at runtime; don't assume the supplied engine labels or availability are universally current.

- **Blink / Chromium:** use agent-browser for supported CDP sessions; use Playwright CLI for controlled Chromium, Chrome or Edge sessions.
- **Gecko:** use Playwright CLI Firefox when it supports the actual task; do not assume Firefox forks expose identical protocols.
- **WebKit / Safari:** Playwright WebKit is not the same installed Safari app. Use Safari's supported WebDriver/automation configuration or native macOS accessibility.
- **Goanna:** native accessibility or visible coordinates; do not assume Gecko adapter compatibility.
- **QtWebEngine:** probe for a documented debugging endpoint; otherwise use native accessibility and physical input.
- **Trident / IE Mode:** use Windows UI Automation and supported enterprise interfaces; treat as legacy and limited.
- **Electron / WebView:** use a documented app debugging interface only if enabled by the app owner; otherwise native accessibility.
- **Text browsers:** operate through the terminal and compact text output.
- **AI-native and workspace browsers:** use documented integration features, but keep ordinary user-visible actions in the same visible-input policy.

## Runtime probe

For every first-seen browser:
1. Read its catalog entry.
2. Identify actual executable/bundle and version.
3. Probe whether the target session is attachable.
4. Probe whether page snapshots expose useful roles/names/refs.
5. Probe whether the desktop accessibility tree exposes browser chrome.
6. Record supported/unsupported/unknown capability with verification method and version.
7. Do not research the same version again unless the probe fails or release changes.

## Compatibility boundaries

- `agent-browser` and `playwright-cli` are browser automation layers; neither makes every browser in the catalog compatible.
- Use their version-specific help before uncommon flags.
- Browser automation does not authorize bypassing account security, CAPTCHAs, access controls, or website policies.
