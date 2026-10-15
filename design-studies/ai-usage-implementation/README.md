# AI Usage destination — implementation report

Completed 2026-10-14 in `/Users/civan/Projects/Donny-2.1-dev` only. No commit or push
for this change. Pre-existing unrelated work was retained. Production was not accessed.

## Behavior

AI Usage replaces Stats in the same position in both the shared application rail
and the legacy FullView rail. The internal `stats` key remains to avoid changing
navigation contracts. `StatsView` now aliases `AIUsageView`; the former task-statistics
screen is removed, including through legacy routes.

The existing `AIUsageSection` and `window.donny.ai.getUsage()` summary are reused.
The dedicated page owns loading, refresh, retry and stale-data feedback. Settings
no longer renders or requests usage; provider, prices, consent and budget configuration
remain in Settings with their existing behavior.

The page shows the existing authoritative lifetime estimated USD cost, input/output
tokens, Today/7-day/30-day/current-month summaries, monthly budget indicators and
30-day chart. The four existing period summaries are preserved; they were summary
cards, not interactive date filters. The chart retains its Tokens/Est. cost toggle
and selectable daily points. Cost bars now normalize to the largest recorded daily
cost even when every day costs less than $1; numeric cost calculations are unchanged.
Zero usage, incomplete token counts and near/over-budget notices remain supported.

The existing summary API does not expose per-model/provider breakdowns or individual
request activity. No such rows or data were invented. No SQLite schemas, IPC contracts,
AI providers, billing calculations, AI Actions or security were changed. File hashes
for main/preload/shared were compared with the start-of-task baseline and are identical.

## Application files changed for this task

- `src/renderer/src/components/AppNav.tsx` — navigation label only.
- `src/renderer/src/views/FullView.tsx` — legacy navigation label only.
- `src/renderer/src/components/AISettingsPanel.tsx` — remove dashboard and usage fetch.
- `src/renderer/src/components/AIUsageSection.tsx` — reuse dashboard, expose lifetime
  totals, refresh accessibility/busy state, daily chart accessibility and cost scale.
- `src/renderer/src/views/StatsView.tsx` — compatibility export, old screen removed.
- `src/renderer/src/views/AIUsageView.tsx` — new read-only destination and request lifecycle.
- `src/renderer/src/styles/ai-usage.css` — scoped Obsidian/ice-blue materials and responsive layout.
- `tests/ai-usage-view.test.ts` — three regressions for totals, routing/settings and zero/busy states.

QA artifacts in this directory: `.gitignore`, `index.html`, `preview.tsx`, `preview.css`,
`build.mjs`, `ai-usage.png`, and this report. Generated `rendered/` is ignored.

## Validation

- `npm run typecheck`: passed.
- `npm test`: 368 passed, 0 failed, 0 skipped.
- `npm run package:dev`: passed after network retry for the Electron download.
- `git diff --check`: passed.
- Packaged identity: `com.donny.app.dev`. Signing skipped because the machine has no
  valid signing identity; the build output is otherwise successful.

Browser checks used actual AIUsageView, AIUsageSection, AppNav and AISettingsPanel
components with an in-memory API. Verified refresh increments the usage request count;
Settings shows no dashboard and makes no usage request; returning to AI Usage reloads;
zero usage stays zero; initial-load error displays Retry; Retry reloads; the cost toggle
uses the full chart scale; narrow content reflows to two period columns without
horizontal overflow. The fixture performs no database reads, writes or AI requests.

`ai-usage.png` is a full-page browser screenshot of these implemented components,
clearly labeled synthetic data. Native macOS capture was attempted for Donny Dev,
but Computer Use returned “Computer Use permissions are not granted”. It is not
presented as a capture of actual usage records or the native macOS window.

To rebuild the isolated preview from the repository root:

```sh
node design-studies/ai-usage-implementation/build.mjs
python3 -m http.server 8772 --bind 127.0.0.1 --directory design-studies/ai-usage-implementation/rendered
```
