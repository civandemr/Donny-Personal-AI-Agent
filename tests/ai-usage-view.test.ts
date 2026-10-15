import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { AIUsageSummary, UsageTotals } from '../src/shared/types'
import { AIUsageSection } from '../src/renderer/src/components/AIUsageSection'
import { AISettingsPanel } from '../src/renderer/src/components/AISettingsPanel'
import { AppNav } from '../src/renderer/src/components/AppNav'
import { AIUsageView } from '../src/renderer/src/views/AIUsageView'
import { StatsView } from '../src/renderer/src/views/StatsView'
;(globalThis as unknown as { React: unknown }).React = React

const totals: UsageTotals = { promptTokens: 1200, completionTokens: 300, totalTokens: 1500, costUsd: 0.0123, requests: 2, unknownUsageRequests: 1 }
const usage: AIUsageSummary = {
  totalPromptTokens: 12000, totalCompletionTokens: 3000, totalCostUsd: 0.1234,
  monthCostUsd: totals.costUsd, month: '2026-10', budgetUsd: 5, nearBudget: false, overBudget: false,
  today: totals, last7Days: totals, last30Days: totals, monthToDate: totals,
  daily: [{ date: '2026-10-14', ...totals }]
}

test('AI Usage presents two metrics, a range selector, and the authoritative lifetime totals in details', () => {
  const html = renderToStaticMarkup(React.createElement(AIUsageSection, { usage, onRefresh() {} }))
  // Two prominent metrics.
  assert.match(html, /Estimated cost/)
  assert.match(html, /Total tokens/)
  // Compact summary formatting.
  assert.match(html, /2K/)
  assert.match(html, /\$0\.01/)
  // Time-range selector.
  for (const label of ['Today', '7 Days', '30 Days', 'Month', 'All Time']) assert.ok(html.includes(label))
  // Details keep full precision and the existing period breakdown.
  assert.match(html, /Show details/)
  assert.match(html, /Input tokens/)
  assert.match(html, /Output tokens/)
  assert.match(html, /Requests/)
  assert.match(html, /\$0\.1234/)
  for (const label of ['Today', 'Last 7 days', 'Last 30 days', 'This month', 'All time']) assert.ok(html.includes(label))
  assert.equal((html.match(/Calls with incomplete token counts/g) ?? []).length, 1)
  assert.match(html, /2026-10-14/)
  assert.match(html, /missing tokens are not estimated/)
  assert.match(html, /Refresh AI usage/)
  assert.doesNotMatch(html, /NaN|Infinity/)
})

test('legacy Stats route resolves to AI Usage and navigation no longer advertises Statistics', () => {
  assert.equal(StatsView, AIUsageView)
  const html = renderToStaticMarkup(React.createElement(AppNav, { coreState: 'idle', active: 'stats', pendingApprovals: 0, onSelect() {} }))
  assert.match(html, /title="AI Usage"/)
  assert.doesNotMatch(html, />Stats<|Statistics/)
  const settings = renderToStaticMarkup(React.createElement(AISettingsPanel))
  assert.match(settings, /AI Provider/)
  assert.match(settings, /Monthly budget/)
  assert.doesNotMatch(settings, /AI Usage|AI usage dashboard|Total estimated cost/)
})

test('zero usage stays zero and refresh disables duplicate refresh actions', () => {
  const zero = { promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0, requests: 0, unknownUsageRequests: 0 }
  const html = renderToStaticMarkup(React.createElement(AIUsageSection, {
    usage: { ...usage, totalPromptTokens: 0, totalCompletionTokens: 0, totalCostUsd: 0, budgetUsd: 0, today: zero, last7Days: zero, last30Days: zero, monthToDate: zero, daily: [{ date: '2026-10-14', ...zero }] },
    refreshing: true, onRefresh() {}
  }))
  assert.match(html, /\$0\.00/)
  assert.match(html, /\$0\.0000/)
  assert.match(html, /aria-busy="true"/)
  assert.match(html, /disabled=""/)
  assert.doesNotMatch(html, /NaN|Infinity|Monthly budget/)
})
