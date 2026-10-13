# Core + Mini — visual approval study 01

Isolated review material, not integrated with Donny. No application source, build,
database, window preference, or package was changed for this study.

## Review files

- `review.html`: standalone review with all four studies and local interactions.
- `study-fragment.html`: source for the inline conversation review.
- `core-sizes.png`: the identical Core at 24, 40 and 64 logical points.
- `mini-default.png`: 390 × 92 pt window, with exterior desktop context/shadow.
- `mini-expanded.png`: 390 × 376 pt window, including 284 pt secondary panel.
- `collapsed.png`: 390 × 48 pt resting state.
- `core-master.png`: original generated Core with alpha.
- `core-preview.png`: downsampled review asset, reused unchanged throughout.
- `CORE_PROMPT.txt`: exact generation prompt; built-in image_gen, no API CLI.

Screenshot files include desktop context outside the measured window. The interactive
review uses one CSS pixel per logical point at 100% browser zoom; when the available
review surface is narrower than 390 pt, the window adapts to fit rather than clipping.
Physical size in a chat image viewer may change with viewer zoom. The 390 pt width
was verified from rendered element bounds, not inferred from an image label.

## Direction

One continuous dark blue material replaces the nested card. The thin 26 pt control
area shares that surface, leaving 66 pt for presence and interaction. The Core uses
thick overlapping illuminated orbital surfaces, a dark opening and blue/violet rim
light. The same asset appears at every size. The Mini uses a 44 pt Core; the separate
scale study shows 24, 40 and 64 pt versions. Typography uses the system font at
13 pt for identity, 12 pt for actions/tasks and 11 pt for supporting task information.
The small DEV marker is permanent; development identity is not removed.

Expanded Mini keeps the top presence intact and adds New chat, Add task, three
sample task rows and access to existing Workspace. Collapsed retains only window
controls, identity, due count, add-task entry and Expand. It has no chat composer or
secondary panel. These are distinct interaction states, not width breakpoints.

## Capability honesty

All task titles/dates are fictional review fixtures. Local checkmarks, disclosure,
Escape and collapse/restore simulate the interaction only. Other controls explain
which existing Donny operation they would invoke. No network calls or application
IPC are made. No voice input, automatic listening, autonomous actions, quick-note
feature, or unimplemented shortcut is shown. No live task is created or completed.

## Native macOS compromises to validate after approval

- The 92 pt silhouette reserves 26 pt for visible controls; a pure reference-style
  capsule would require moving or hiding window controls. This study keeps them.
- Traffic lights here are drawn preview controls for the existing frameless app,
  not proof of system-provided title-bar control placement.
- Material, edge light and shadow are rendered approximations. Actual native
  vibrancy, wallpaper response, corner clipping and compositor shadow need a native
  prototype. An opaque material should remain a viable fallback.
- The exterior shadow is outside the measured window silhouette; it must not be
  implemented as a large opaque container around the Mini.
- Chat and task editing continue to require larger temporary windows. A 390 × 92 pt
  presence bar is not being presented as a place to complete a full conversation
  or task form.
- The static Core asset establishes visual direction only. Animation/optical tuning,
  especially at 24 pt, remains a separate approval step.

## Review checks performed

Rendered bounds: 390×92, 390×376, 390×48; Core boxes 24×24, 40×40, 64×64.
All assets loaded; panel contents fit without overflow. Disclosure expands to 376,
Escape restores 92 and focus; resting expands to 92 and returns to 48. A narrow
360px review viewport has no horizontal overflow. Screenshots inspected at 1×.

Approval sought: Core geometry/depth, single-surface silhouette, material/typography,
and the relationship between presence, expanded tasks and resting state. No visual
approval is presumed by producing these files.
