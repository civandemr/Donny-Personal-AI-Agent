# Donny 2.2 — approved Core + Mini implementation

This supersedes the earlier Phase 2 visual correction. The user approved the
Core + Mini study and requested that expanded Mini omit the redundant New chat
action. Implementation stays in the development checkout; no Phase 3 or commit.

## Visual hierarchy

The native compact size is 390 × 92 logical pixels: 26px integrated window controls
and a 66px presence row. A single continuous dark blue surface replaces the card
inside a window. The approved orbital asset is shared at every Core size (24, 40,
64pt supported; Mini uses 44pt). Identity is 13px system type, status 11px, and a
quiet DEV marker remains visible. Chat/Review and disclosure are the primary actions.
No microphone, listening claim or unsupported capability is shown.

Expanded Mini is 390 × 376px. Its only quick action is Add task; the existing Chat
entry remains above it. Three ordinary task rows fit without scrolling; additional
overdue content scrolls. Completion, editing, deletion, course/source labels and
actual task times use existing handlers. The footer opens the existing Workspace.
Loading, error and empty states remain supported. Escape closes the panel and
returns focus to disclosure.

Add task now opens the existing full task editor (temporary native height 640px,
clamped to the display). There is no inline quick-add field or draft in Mini.
Closing the editor restores the panel or compact state underneath it. The separate
Collapsed resting state remains 48px with Core, identity, due count and task/expand
shortcuts. Adding a task there expands before opening the editor.

Core state comes from the existing conversation owner: idle, generating, or an
unexpired pending approval. Thinking uses restrained opacity motion, disabled by
Reduce Motion. Approval displays a small marker and routes Review to the existing
approval card; no approval execution controls were duplicated. Chat stays mounted
while hidden and owns conversation/stream state.

## Validation and limits

See [APPROVED_MINI_IMPLEMENTATION.md](APPROVED_MINI_IMPLEMENTATION.md) for the exact
files, test results, actual-component screenshots, native limitations and remaining
macOS checks. [NATIVE_MINI_WINDOW.md](NATIVE_MINI_WINDOW.md) documents native bounds
ownership and restoration. [design-studies/core-mini-v1](design-studies/core-mini-v1)
remains the original approval artifact, including its superseded New chat button.
