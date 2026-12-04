# Visible physical desktop input

Use native desktop input when the user wants to see the real pointer move and actual typing occur. Consult the installed adapter's version-specific help; command names and headed-mode flags can change.

## Preflight

```bash
sivagent doctor
agent-desktop status
agent-desktop skills get desktop
agent-desktop skills get platform
```

- Identify the exact foreground window and intended app/profile before acting.
- Keep the interactive desktop unlocked. Do not attempt secure desktop, UAC, lock-screen, or permission-prompt automation.
- Enable the adapter's documented headed/physical-input mode for the whole command sequence. A visible window or DOM click does not prove OS-level input.
- Use only one physical-input controller at a time.

## Windows indicator lifecycle

Run `sivagent computer start` before the first physical action and wait for it to report an active process. Keep the blue monitor frame visible during every action and pause. Refresh its 15-minute lease with `sivagent computer heartbeat` during sessions longer than about ten minutes; the overlay removes itself when the lease lapses or the state turns inactive. Run `sivagent computer stop` in a finally-style cleanup after success, error, cancellation, or abandonment. Use `sivagent computer status` when state is uncertain.

The indicator is click-through and non-activating. It is not proof of consent and does not stop an automation adapter. Do not show it for DOM-only work that never controls the visible OS desktop.

## Target and coordinate discipline

1. Locate the target semantically through accessibility, a browser snapshot, or a targeted DOM query.
2. Scroll it into view and refresh its bounds/reference; never click stale geometry.
3. Confirm the foreground window immediately before moving the pointer.
4. Convert coordinates through the adapter's documented coordinate space. Account for browser chrome, viewport offset, CSS pixels versus physical pixels, display scaling, scrolling, zoom, and monitor origin. Never assume viewport `(0,0)` equals screen `(0,0)`.
5. Aim at a clear interior point of the target rectangle, normally its center. Avoid edges, overlapping overlays, and disabled states.
6. Move the real pointer smoothly, wait for pointer arrival, then click. Use a screenshot only when semantic state cannot resolve the target or result.

Recompute geometry after navigation, scrolling, resizing, zoom, reflow, dialogs, stale references, or monitor/DPI changes. Stop instead of guessing if the active window or target changes unexpectedly.

## Mouse and keyboard behavior

- Use one adapter command for a continuous movement or typed string rather than model-planned pixel or per-character micro-actions.
- Verify focus before typing. Read the existing field state before clearing or replacing content; do not select-all in an ambiguous context.
- Type through actual key events. Do not use clipboard paste, DOM assignment, `fill`, or silent accessibility value-setting unless the user explicitly chooses speed over visible typing.
- Check how the installed adapter handles newlines, key chords, non-ASCII text, and IME composition. Avoid pressing Enter inadvertently in single-line forms.
- Treat typed passwords and tokens as secrets; never echo them into logs, snapshots, profiles, or recovery caches.
- Keep batches short and verify once after each batch rather than screenshotting every action.

## Verification and recovery

Verify the expected state change, not merely a zero exit code: field value, checked state, dialog title, URL, active window, or a small accessibility subtree. If the result is uncertain, stop physical input and re-observe before retrying. Obtain approval immediately before submissions, deletion, publication, purchases, messages, security changes, or other consequential actions.
