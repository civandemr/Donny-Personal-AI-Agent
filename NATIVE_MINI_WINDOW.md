# Donny 2.2 — Phase 2.1 native Mini window

Work is confined to `~/Projects/Donny-2.1-dev`. No commit, push, Phase 3,
production application launch, production database access, schema change, or
identity configuration change is part of this work.

Current visual integration and validation: [APPROVED_MINI_IMPLEMENTATION.md](APPROVED_MINI_IMPLEMENTATION.md).

## Native policy

`NativeWindowLayoutController` is the sole owner of native bounds and constraints.
It replaces the previous overlapping collapsed/chat bounds flags in `window.ts`.
The renderer asks for named transitions through the existing trusted IPC wrapper;
it does not send dimensions or resize itself from viewport observations.

| State | Native bounds and restoration |
| --- | --- |
| Mini | Starts at 390 × 92px; width may be resized between 320 and 500px, height locked. 26px integrated chrome + 66px presence bar. |
| Mini panel | Same width, 376px height, clamped to work area. Closing restores the compact anchor and height. |
| Mini editor | Temporary 640px height within the Mini panel state; modal body scrolls on smaller displays. Closing restores the underlying panel or compact bar. |
| Chat / existing Focus layout | At least 760 × 560px when the display permits. Captures pre-chat layout, bounds and maximized state; closing restores them. Chat remains mounted while hidden, preserving conversation/stream ownership. |
| Collapsed | Independent 48px resting bar. Exits chat first, dismisses editors, preserves panel intent. Expanding follows the dragged collapsed location. |
| Workspace | Existing medium/full productivity views; minimum 520 × 360px, constrained by display. Width only adapts these existing views; it cannot turn Workspace into Mini. |

The Workspace button explicitly leaves Mini; the Mini button returns to it.
The green control enters Workspace before maximizing. Red hide, yellow minimize,
pin/always-on-top, native dragging and the existing keyboard handlers remain.
No microphone or voice capability is added. The refined orbital Core is unchanged.

Constraints are released before applying a new rectangle, then reinstalled with
minimums limited to the display work area. Programmatic rectangles are ignored by
the existing debounced persistence listener. Repeated identical requests do not
resize. Display removal/work-area changes re-clamp the current state. Maximized
Workspace/Chat state is preserved during restoration and display changes.

## Persistence and restart

Existing `windowBounds` continues to store only Workspace bounds. The optional
`miniWindowBounds` preference stores Mini position/width independently, with its
compact height. `windowPresentation` remembers explicit Mini/Workspace choice.
No schema migration is needed. An installation without this new preference starts
in compact Mini while retaining its previous full bounds for Workspace.

Panel, editor, chat and collapsed states are transient across process restart;
the chosen base presentation reopens. Hide/show keeps the current live state.
Returning to a saved position on a disconnected display clamps it into the current
work area. Chat resize/move does not overwrite either saved base presentation.

## Tradeoffs

- The approved 390 × 92px Mini now uses compact integrated controls. An existing
  saved Mini width is retained; its compact height is normalized to 92px.
- Panel/editor use bounded height presets with scrolling; there is no continuous
  DOM measurement loop. Expansion near a screen edge can move upward to fit;
  closing returns to the compact anchor.
- Existing medium/full views remain the productivity environment. No new Focus
  or Workspace redesign is included.
- The existing frameless traffic-light controls remain React controls invoking
  native operations; this change does not replace them with system title-bar chrome.
- Packaging is unsigned because this machine has no valid signing identity.

## Exact Phase 2.1 files

New:
- `src/main/nativeWindowLayout.ts`
- `src/shared/windowLayout.ts`
- `NATIVE_MINI_WINDOW.md`

Modified:
- `src/main/window.ts`
- `src/main/ipc.ts`
- `src/preload/index.ts`
- `src/shared/api.ts`
- `src/shared/ipc.ts`
- `src/renderer/src/shell/windowShell.ts`
- `src/renderer/src/shell/useWindowShell.ts`
- `src/renderer/src/shell/mode.ts`
- `src/renderer/src/shell/AppShell.tsx`
- `src/renderer/src/shell/ModeRouter.tsx`
- `src/renderer/src/shell/WindowChrome.tsx`
- `src/renderer/src/components/TitleBar.tsx`
- `src/renderer/src/components/Modal.tsx`
- `src/renderer/src/views/MiniView.tsx`
- `tests/window-bounds.test.ts`
- `tests/window-shell.test.ts`
- `MINI_PRESENCE.md`

The working tree also retains earlier Phase 2 visual changes in
`src/renderer/src/components/ChatView.tsx`, `QuickAdd.tsx`, `DonnyCore.tsx`,
`src/renderer/src/lib/coreState.ts`, `src/renderer/src/styles/globals.css`,
`presence.css`, and `tests/mini-presence.test.ts`.

## Validation

Automated window tests exercise the actual main-process integration with Electron
and persistence replaced at their boundaries. They do not open a real database.
Cases cover compact dimensions/constraints, repeated panel requests, panel and
editor restoration, pre-chat bounds, collapsed dragging, saved Workspace bounds,
Mini and Workspace restart, maximization, small/removed displays, listener cleanup
and recreation. Shell tests cover late snapshot races, explicit mode resolution,
panel/chat continuity and chat remaining mounted.

Final command results and native macOS observations are recorded below after checks.

## Manual macOS checks

Use only `dist-dev/mac-arm64/Donny Dev.app` (`com.donny.app.dev`).

- Launch/relaunch: Mini closely wraps Core, identity and interaction controls;
  no large empty container. Panel opens/closes and Escape restores focus.
- Drag near each screen edge, open panel/chat/editor, close, collapse and expand.
  Check Retina scaling, a small display, and physically disconnecting a monitor.
- Switch Workspace, resize, return to Mini, quit/relaunch, reopen Workspace and
  verify the prior full size. Check maximize/unmaximize, hide/reopen and minimize.
- During a real stream, hide chat to Mini, reopen chat and confirm continuity.
  Repeat with a pending approval; approve/reject once through the existing card.
- Use task edit/create/cancel and the Add task shortcut by keyboard; confirm fields and actions
  remain reachable on a short screen. Check tab focus and system Reduce Motion.

Live AI requests, approvals and task mutations should be checked with intentional
Dev test data; no such mutations are needed to verify window geometry.

## Historical results (before approved-study integration)

- `npm run typecheck`: passed (main/preload and renderer).
- `npm test`: 311 passed, 0 failed, 0 skipped.
- `npm run package`: passed after retrying with network permission. The generated
  production-channel artifact stayed inside the dev checkout and was not launched.
- `npm run package:dev`: passed after retrying with network permission; final `out`
  and `dist-dev` artifacts use the development build.
- `git diff --check`: passed.
- Dev bundle identity: `Donny Dev`, `com.donny.app.dev`. Both builds report signing
  skipped because no valid signing certificate is available.
- Native GUI validation was attempted using the exact packaged Donny Dev path.
  Computer Use returned **“Computer Use permissions are not granted”**. No actual
  native screenshot or live interaction was available, so the manual macOS checks
  above remain required. Automated geometry tests are not a substitute for that
  visual approval.

No commit or push was made. Production Donny and its database were not accessed.
