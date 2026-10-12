# Donny 2.2 — Phase 1 window shell

## Boundaries

`App.tsx` now only composes StoreProvider and AppShell. AppShell owns selected date
and editor state, appearance variables, and the stable chat host. `ModeRouter`
is the boundary for existing MiniView, MediumView, and FullView. Feature internals
and navigation remain unchanged.

`windowShell.ts` is a small renderer state store consumed by `useWindowShell` with
React's built-in useSyncExternalStore. It owns one resize subscription and one
collapsed-event subscription, with idempotent cleanup and StrictMode restart support.
Snapshots update only on change. Resize never sends IPC or writes preferences.
An initial getState request uses the existing bridge; later events/local collapse
win over a stale initial response. A failed initial read falls back to events.

`WindowChrome` selects exactly one existing bar. `NativeWindowControls` centralizes
the two/three traffic-light controls with their original styling and bridge calls.
Hide, minimize, maximize, collapse, expand, always-on-top, and drag/no-drag regions
keep their original operations and locations. Native buttons gain explicit labels;
always-on-top exposes pressed state.

## Old and new mode models

Previously App owned a local width hook, width resolver, collapse/chat lifecycle,
editors, and selected date in one component. Now `resolveMode` is the only width
policy and returns two deliberately separate concepts:

| Width | Existing layout rendered | Future experience capacity |
| --- | --- | --- |
| <520px | mini / MiniView | mini |
| 520px to <980px | medium / MediumView | focus |
| >=980px | full / FullView | workspace |

The future RequestedMode is auto, mini, focus, or workspace. `effective` is capped
by current width capacity without erasing the request. For example workspace
requested at 460px resolves to mini, at 760px to focus, and at 1100px to workspace.
Requesting mini on a wide window retains mini intent. This is a provisional sizing
model, not a claim that those future experiences are implemented.

**The current router uses `layout`, never `effective`.** The default remains auto;
there is no mode selector, automatic native resize, or persisted mode preference.
Dimensions include height, but legacy layout is intentionally width-only: the main
process retains its 360px expanded minimum and 48px collapsed constraints. Future
experience-specific height requirements must be decided when those views exist.
Collapsed is independent and never overwrites the requested mode.

Future user switching should call `requestMode`, retain intent when constrained,
and activate a reviewed experience router only when real views exist. If persistence
is later approved, add an optional existing-preference key with auto as the missing
value; never infer mode intent from chat-expanded bounds. Any native size request
must be a separate explicit policy, not a renderer resize-effect feedback loop.

## Chat, component identity, and persistence

Chat remains the existing overlay experience and still calls setChatLayout on
open/close. Repeated opens/closes are idempotent. Its mounted host is outside the
mode router and remains mounted after first use, including while collapsed, so
resize/collapse cannot replace its streaming subscription or conversation state.
Collapse hides chat immediately and relies on the main process's existing
exit-chat-before-collapse ordering. External collapse events also hide chat.
This intentionally fixes the former collapsed early-return unmount.

Editors and selected date stay above the router and survive ordinary resizing.
Collapse still dismisses active editors, matching the baseline. A new task queued
from the collapsed bar remains available on expansion as before. View-local state
(such as FullView's selected navigation tab) still follows the legacy mounting
behavior when changing width bands or opening chat; this phase adds no cache of
hidden feature views. Chat is not moved into Focus.

The main process is unchanged: it alone remembers preChatBounds, saves expanded
bounds, clamps restoration to the current display, skips collapsed/chat bounds
persistence, and restores limits on expansion. Existing preference formats, SQLite,
IPC validation, compiled identity guards, production paths, and integrations are
untouched. No new preference is written by the renderer shell.

## Validation and manual review

Tests cover exact width boundaries, future intent constraints, independent collapse,
chat open/close/collapse and resize, snapshot/event races, subscription cleanup,
chrome callbacks/accessibility, and transient mode compatibility. Main-window tests
bundle the real unchanged window.ts with mocked Electron and preference boundaries;
they exercise pre-chat restoration, display clamping, bounds saving exclusions,
48px collapse constraints, expand restoration, and maximize behavior. They never
open Electron, a real database, or user preferences. Existing isolation/identity
and chat/approval regressions remain in the full suite.

Required validation: npm run typecheck, npm test, npm run package:dev, git diff --check.

Manual checks in **Donny Dev only** remain necessary:
- Drag, traffic lights, pin, collapse/expand, maximize/unmaximize on macOS.
- Resize across 519/520 and 979/980 with a selected date and an unsaved task editor.
- Open chat from a narrow window, stream, resize, close, and verify original bounds.
- Collapse during streaming, expand, reopen chat, and verify continuity/cancellation.
- Move between displays, reopen the app, and verify saved bounds/preferences.
- Keyboard focus order and clipped rings in the unchanged frameless controls.

No visual redesign, Phase 2 implementation, dependencies, commits, or pushes.

Final automated results: typecheck passed; all 299 tests passed (13 new Phase 1
tests); dev packaging passed after retrying the sandbox-blocked GitHub download
with network permission; git diff --check passed. The dev package is unsigned
because no valid macOS signing identity is available. No app was launched for
native visual/manual validation.
