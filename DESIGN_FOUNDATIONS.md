# Donny 2.2 — Phase 0 foundations

The active appearance remains Donny 2.1. The reference image informs the future
brand palette; no screens, window modes, navigation, or AI presence are implemented.

## Token ownership

`src/renderer/src/styles/tokens.css` is the source of truth for CSS design tokens.
It is imported after Tailwind by `globals.css`.

- Existing `--color-bg`, `surface`, `surface-2`, `surface-3`, `line`, `line-strong`,
  `ink`, `ink-2`, `ink-3`, `accent`, `accent-strong`, `accent-soft`, priority colors,
  and `--radius-widget` retain their values and utility APIs.
- Semantic Tailwind aliases: `canvas`, `panel`, `elevated`, `overlay`, `border`,
  `border-strong`, `text-primary`, `text-secondary`, `text-muted`, `action`,
  `action-hover`, `action-subtle`. For example: `bg-panel`, `text-text-primary`.
  These use `@theme inline` so inherited appearance overrides resolve locally.
- `--brand-*` records all nine proposed 2.2 palette values. These are reference
  values only, not an enabled appearance preset. Do not use them to bypass user accents.
- Typography: native system sans, system monospace; caption 11, label 12, body 13,
  heading 15, title 20px, with matching line heights; regular/medium/semibold weights.
- Spacing: Tailwind's explicit 4px base, plus `--space-1/2/3/4/5/6/8/10` (4–40px).
  Existing half-step control spacing remains for visual compatibility.
- Radius: control 8, panel 12, widget 14, dialog 16px, pill 9999px.
- Elevation: surface and overlay shadows. No new glow is applied.
- Status: success, warning, danger, info; neutral uses secondary text.
- Interaction: hover, pressed, track, control border, disabled opacity, on-accent
  foreground; independent high-contrast focus color, width, and offset.
- Motion: instant 0, fast 100, feedback 150, enter 160, standard 200, draw 260,
  emphasis 300, ring 500, presence 2400ms; check delay 30ms. Standard, enter,
  check, draw, ring, and presence easing. Presence timing is reserved for future work.

Persisted accent preferences still flow through App.tsx's existing wrapper in both
collapsed and expanded states. The only added appearance value is `--color-on-accent`,
computed for shared primary buttons. All current presets meet 4.5:1 for both normal
and hover backgrounds. Arbitrary future accent values need their own contrast review;
the helper chooses the better worst-case foreground, not an unconditional AA guarantee.
Do not redefine accent aliases on `:root`: that would resolve them outside the wrapper.

## Primitives

All existing exports and default button dimensions remain available in `components/ui.tsx`.

- `Surface`: base/raised/overlay, native div attributes, no mandatory padding or width.
  `container` explicitly enables inline-size containment for future `@container` rules.
  It defaults off because containment can change intrinsic sizing.
- `Button`: existing ghost/subtle/primary/danger and sm/md APIs; token-based interaction
  states and native button attributes. Primary text follows the scoped foreground.
- `IconButton`: same API plus a required `aria-label`; decorative child icon is hidden
  from assistive technology. Use an explicit visible label elsewhere when necessary.
- `StatusIndicator`: visible label and decorative color dot, with `announce` opt-in
  to a polite status live region. Status information never relies on color alone.
- `Checkbox`: retains click/checked behavior, accepts accessible naming/description and
  disabled attributes, and has a fallback completion label. Prefer a task-specific name.
- `SectionHeader`: retains h2 semantics, count (including zero), and actions; allows
  headings to wrap in narrow panels and uses secondary text for readability.
- `ProgressBar`, `EmptyState`, and decorative `Dot`: safely reuse tokens.

No tooltip component is added: the current scope does not justify tooltip positioning,
focus management, or a dependency. IconButton's accessible name must not depend on title.

## Accessibility and motion

Global low-specificity `:focus-visible` styles cover native controls, links, tabindex
surfaces, and an opt-in `.ui-focus` class. Existing component overrides can still win.
Reduced-motion preference suppresses view and checkbox effects, hides decorative rings,
removes checkbox press scaling, and reduces other CSS animations/transitions (including
pseudo-elements) to near-zero duration. The completed checkmark remains visible.
JavaScript-driven motion added in later phases must also respect this preference.

## Review scope and limitations

Intentional visible differences: contrasting shared primary-button text, brighter shared
section headings/empty-state hints, keyboard focus outlines, explicit pressed feedback,
consistent primitive line heights, and reduced animation when requested. Existing layout
structure, background palette, accent selection, and normal checkbox animation timings remain.

This is not a full accessibility migration. Legacy screen-specific hardcoded colors,
small controls, muted text, and non-shared accent controls remain for a separate review.
The new Surface, IconButton, and StatusIndicator are opt-in foundations, not screen replacements.
Manual Donny Dev checks should cover keyboard focus clipping, narrow headings, all accent
presets, and macOS Reduce Motion. Automated render tests do not verify native window visuals.

Validation for this change: `npm run typecheck`, `npm test`, `npm run package:dev`,
and `git diff --check`. Tests use synthetic temporary databases. Do not launch production
or change production storage, channel guards, or build configuration.
