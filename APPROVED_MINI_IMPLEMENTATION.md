# Approved Core + Mini integration — 2026-10-13

## Phase 2 checkpoint

The user has now visually approved Mini and the refined Task Editor. The checkpoint
also includes `TaskEditor.tsx` and its scoped `globals.css` refinements: full-width
priority choices, aligned date/time fields, compact spacing, ice-blue focus and
save controls. The complete pending diff was reviewed as Phase 2 work; typecheck,
all 312 tests and `git diff --check` passed again before the checkpoint commit.
No Phase 3 application implementation is included. Native verification limitations
below record the earlier automated review, not a withdrawal of user visual approval.

Implemented only in `/Users/civan/Projects/Donny-2.1-dev`. At initial delivery: no commit, push, Phase 3,
production application launch, production database access, or identity change.

## Result

- Same approved luminous orbital asset throughout; layered blue/violet surfaces and
  recognizable depth replace the thin orbital SVG. 256px source supports 24/40/64pt
  at Retina resolution; Mini uses 44pt, Collapsed 24pt.
- 390 × 92 Mini: 26px integrated controls plus 66px presence. Continuous 22px rounded
  silhouette, quiet DEV marker, 13px identity and 11px real status, compact Chat and
  disclosure controls. No oversized card or empty application container.
- 390 × 376 expanded Mini: one Add task action, three compact task rows, due summary
  and Workspace access. The redundant New chat quick action is omitted. The existing
  conversation view still provides its normal New chat function.
- Collapsed remains a separate 48px state, with 16px corners, Core and existing
  task/expand shortcuts. Chat/Workspace use the existing layouts and owners.
- Existing native state machine is retained; compact/panel dimensions are changed
  centrally. Workspace bounds are never replaced by Mini bounds. Prior saved Mini
  widths are respected, so an existing installation can reopen wider than 390px.

## Files changed for this approved-study integration

Application:

- `src/renderer/src/assets/donny-core.png` (new, approved study asset)
- `src/renderer/src/components/DonnyCore.tsx`
- `src/renderer/src/components/CollapsedBar.tsx`
- `src/renderer/src/components/TitleBar.tsx`
- `src/renderer/src/views/MiniView.tsx`
- `src/renderer/src/shell/AppShell.tsx`
- `src/renderer/src/shell/ModeRouter.tsx`
- `src/renderer/src/shell/NativeWindowControls.tsx`
- `src/renderer/src/shell/WindowChrome.tsx`
- `src/renderer/src/styles/presence.css`
- `src/renderer/src/styles/globals.css`
- `src/main/window.ts`
- `src/shared/windowLayout.ts`

Tests and documentation:

- `tests/mini-presence.test.ts`
- `tests/window-bounds.test.ts`
- `MINI_PRESENCE.md`
- `NATIVE_MINI_WINDOW.md`
- `APPROVED_MINI_IMPLEMENTATION.md`
- `design-studies/core-mini-implementation/index.html`
- `design-studies/core-mini-implementation/preview.tsx`
- `design-studies/core-mini-implementation/preview.css`
- `design-studies/core-mini-implementation/build.mjs`
- `design-studies/core-mini-implementation/.gitignore`
- `design-studies/core-mini-implementation/README.md`
- `design-studies/core-mini-implementation/mini-default.{jpg,png}`
- `design-studies/core-mini-implementation/mini-expanded.{jpg,png}`
- `design-studies/core-mini-implementation/collapsed.{jpg,png}`

Earlier uncommitted Phase 2/2.1 changes remain in the working tree. Their native IPC,
layout controller, chat-state integration and files are documented in
[NATIVE_MINI_WINDOW.md](NATIVE_MINI_WINDOW.md); they have not been discarded or committed.
The original `design-studies/core-mini-v1` approval artifacts are retained.

## Validation

- `npm run typecheck`: passed, main/preload and renderer.
- `npm test`: 312 passed, 0 failed/skipped. Covers compact/panel/editor/chat/collapsed
  bounds, pre-chat restoration, saved Workspace, restart/recreation, maximization,
  display clamping, layout snapshot races, Core states and existing task callbacks.
  Updated coverage verifies the shared Core asset at 24/40/64 and no redundant
  expanded New chat action.
- `npm run package`: passed after retry with network permission (sandbox DNS blocked
  the initial Electron download). Artifact remains inside this development checkout;
  the production-channel package was not launched.
- `npm run package:dev`: passed after network retry. Final `out` and `dist-dev`
  use the development build, including the final panel spacing adjustment.
- `git diff --check`: passed.
- Final bundle identity verified: `Donny Dev` / `com.donny.app.dev`. Packaging is
  unsigned because no valid signing identity is installed.

Actual renderer components and the actual native layout controller were exercised
in an isolated browser fixture with in-memory synthetic data, without database
or live AI access. Default/panel/editor/chat/back/Escape/collapsed transitions were
verified. Three task rows fit exactly in their 165px viewport without scrolling.
See the [QA fixture report](design-studies/core-mini-implementation/README.md).

![Actual Mini components](design-studies/core-mini-implementation/mini-default.png)
![Actual expanded components](design-studies/core-mini-implementation/mini-expanded.png)
![Actual Collapsed components](design-studies/core-mini-implementation/collapsed.png)

These screenshots show real application components in a browser fixture, not native
macOS captures. The fixture supplies its own external shadow.

## Behavioral and macOS tradeoffs

- Core uses the approved raster asset, not procedural 3D rendering. It remains sharp
  at the requested sizes. Thinking pulses opacity; no unsupported voice/listening or
  invented autonomous-action state is implied. Reduced motion disables the pulse.
- Materials are opaque layered gradients. Native desktop vibrancy is not introduced.
- Transparent BrowserWindow corners expose the CSS silhouette while each application
  presentation paints its own opaque background. Native shadow/compositor behavior
  remains unverified on this Mac. Existing custom traffic-light controls still invoke
  native actions; they are not AppKit title-bar buttons.
- Add task opens the existing full editor at a bounded 640px height; it temporarily
  expands Mini and restores the underlying state when closed. Long lists/short
  displays scroll rather than triggering content measurement/resize loops.
- Chat remains mounted and owns streaming/approvals. Its presentation was not redesigned.

Direct inspection of the exact packaged Donny Dev app was attempted, but Computer
Use reported pending Accessibility and Screen Recording permissions. Consequently
native visual approval cannot be claimed from the browser and automated checks.

## Remaining manual macOS checks

Use `dist-dev/mac-arm64/Donny Dev.app` only:

1. Confirm the actual native window closely wraps Mini, corners are transparent and
   native shadow looks correct on light and dark desktops, including Retina scaling.
2. Drag/pin/minimize/hide/reopen; use traffic lights, collapse/expand and keyboard
   shortcuts. Open/close panel, chat and task editor near all display edges.
3. Resize Workspace, return to Mini, restart and reopen Workspace; confirm its saved
   bounds. Repeat with a smaller display and monitor disconnection.
4. With intentional Dev test data, verify task edits/completion/deletion and an active
   chat stream plus a pending approval across Mini/Chat transitions. Verify keyboard
   focus and system Reduce Motion.
