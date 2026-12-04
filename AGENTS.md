# SivAgent-Desktop maintainer instructions

- Keep `skills/sivagent-desktop/SKILL.md` concise; place details in on-demand references.
- Preserve all user-supplied browser inventory entries in `schemas/browser-inventory.json`.
- Do not claim every browser/version has been tested.
- Keep Windows and macOS guidance in parity.
- Preserve visible physical pointer/keyboard behavior as the default.
- Route verbose CLI output through `sivagent run` / SivCompact.
- Do not store credentials, cookies, tokens, clipboard data, private content or screenshots in learning profiles.
- Keep third-party references in `THIRD_PARTY_NOTICES.md` and `docs/THIRD-PARTY-NOTICES-AND-REVIEW.md`, not in the agent-facing skill body.
- Keep the Windows SivAgent Computer overlay click-through and non-activating; never record or capture screen/input data.
- Keep the OpenCode plugin lifecycle aligned with the overlay CLI start/stop commands.
