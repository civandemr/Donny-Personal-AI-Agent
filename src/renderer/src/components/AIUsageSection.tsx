import { useEffect, useMemo, useState } from 'react'
import type { AIUsageSummary, DailyUsagePoint, UsageTotals } from '@shared/types'
import { RefreshIcon } from './Icon'

interface AIUsageSectionProps {
  usage: AIUsageSummary
  onRefresh: () => void
  refreshing?: boolean
}

type RangeKey = 'today' | '7d' | '30d' | 'month' | 'all'

const RANGES: { key: RangeKey; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: '7d', label: '7 Days' },
  { key: '30d', label: '30 Days' },
  { key: 'month', label: 'Month' },
  { key: 'all', label: 'All Time' }
]

const EMPTY: UsageTotals = {
  promptTokens: 0,
  completionTokens: 0,
  totalTokens: 0,
  costUsd: 0,
  requests: 0,
  unknownUsageRequests: 0
}

/** Compact summary formatting — full precision stays in the details section. */
function fmtTokensShort(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0'
  if (n >= 1_000_000_000) return `${Math.round((n / 1_000_000_000) * 10) / 10}B`
  if (n >= 1_000_000) return `${Math.round((n / 1_000_000) * 10) / 10}M`
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`
  return String(n)
}

function fmtCostShort(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '$0.00'
  if (n < 0.01) return '<$0.01'
  return `$${n.toFixed(2)}`
}

function fmtTokensFull(n: number): string {
  return (Number.isFinite(n) ? n : 0).toLocaleString('en-US')
}

function fmtCostFull(n: number): string {
  return `$${(Number.isFinite(n) ? n : 0).toFixed(4)}`
}

function totalsForRange(usage: AIUsageSummary, range: RangeKey): { totals: UsageTotals; requestsKnown: boolean } {
  switch (range) {
    case 'today':
      return { totals: usage.today ?? EMPTY, requestsKnown: true }
    case '7d':
      return { totals: usage.last7Days ?? EMPTY, requestsKnown: true }
    case '30d':
      return { totals: usage.last30Days ?? EMPTY, requestsKnown: true }
    case 'month':
      return { totals: usage.monthToDate ?? EMPTY, requestsKnown: true }
    case 'all': {
      const promptTokens = usage.totalPromptTokens
      const completionTokens = usage.totalCompletionTokens
      return {
        totals: {
          promptTokens,
          completionTokens,
          totalTokens: promptTokens + completionTokens,
          costUsd: usage.totalCostUsd,
          requests: 0,
          unknownUsageRequests: 0
        },
        requestsKnown: false
      }
    }
  }
}

/** Chart window for a range, limited to the history the summary actually provides. */
function dailyForRange(usage: AIUsageSummary, range: RangeKey): DailyUsagePoint[] {
  const daily = usage.daily ?? []
  switch (range) {
    case 'today':
      return daily.slice(-1)
    case '7d':
      return daily.slice(-7)
    case '30d':
    case 'all':
      return daily
    case 'month':
      return daily.filter((d) => d.date.startsWith(usage.month))
  }
}

function UsageChart({
  daily,
  rangeLabel,
  limited
}: {
  daily: DailyUsagePoint[]
  rangeLabel: string
  limited: boolean
}) {
  const [metric, setMetric] = useState<'tokens' | 'cost'>('tokens')
  const [selected, setSelected] = useState<number | null>(null)

  useEffect(() => {
    setSelected(null)
  }, [daily])

  const values = useMemo(
    () => daily.map((d) => (metric === 'cost' ? d.costUsd : d.totalTokens)),
    [daily, metric]
  )
  const max = Math.max(0, ...values)
  const selectedPoint = selected != null ? daily[selected] : undefined

  return (
    <div className="ai-usage-chart">
      <div className="ai-usage-chart-head">
        <span className="ai-usage-chart-title">
          Daily usage · {rangeLabel}
          {limited && <span className="ai-usage-chart-sub"> · last 30 days of history</span>}
        </span>
        <div className="ai-usage-toggle" aria-label="Chart metric">
          {(['tokens', 'cost'] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={metric === m}
              onClick={() => setMetric(m)}
              className={`ai-usage-toggle-btn ${metric === m ? 'is-active' : ''}`}
            >
              {m === 'tokens' ? 'Tokens' : 'Estimated cost'}
            </button>
          ))}
        </div>
      </div>

      <div className="ai-usage-bars">
        {daily.map((point, index) => {
          const value = values[index]
          const height = value > 0 ? Math.max(5, Math.round((value / max) * 100)) : 3
          const active = selected === index
          return (
            <button
              key={point.date}
              type="button"
              title={`${point.date} · ${fmtTokensFull(point.totalTokens)} tokens · ${fmtCostFull(point.costUsd)}`}
              aria-label={`${point.date} · ${fmtTokensFull(point.totalTokens)} tokens · estimated ${fmtCostFull(point.costUsd)}`}
              aria-pressed={active}
              onClick={() => setSelected(active ? null : index)}
              style={{ height: `${height}%` }}
              className={`ai-usage-bar ${active ? 'is-active' : value > 0 ? 'has-value' : ''}`}
            />
          )
        })}
      </div>

      <div className="ai-usage-chart-foot">
        <span>{daily[0]?.date.slice(5)}</span>
        {selectedPoint ? (
          <span className="ai-usage-chart-readout">
            {selectedPoint.date} · {fmtTokensFull(selectedPoint.totalTokens)} tok · {fmtCostFull(selectedPoint.costUsd)}
          </span>
        ) : (
          <span>{daily[daily.length - 1]?.date.slice(5)}</span>
        )}
      </div>
    </div>
  )
}

export function AIUsageSection({ usage, onRefresh, refreshing = false }: AIUsageSectionProps) {
  const [range, setRange] = useState<RangeKey>('30d')

  const { totals, requestsKnown } = useMemo(() => totalsForRange(usage, range), [usage, range])
  const daily = useMemo(() => dailyForRange(usage, range), [usage, range])
  const rangeLabel = RANGES.find((r) => r.key === range)?.label ?? ''

  const budget = usage.budgetUsd
  const monthCost = usage.monthToDate?.costUsd ?? 0
  const percent = budget > 0 ? Math.min(100, (monthCost / budget) * 100) : 0

  return (
    <section className="ai-usage-dashboard" aria-label="AI usage dashboard" aria-busy={refreshing}>
      <div className="ai-usage-topbar">
        <div className="ai-usage-ranges" aria-label="Time range">
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              aria-pressed={range === r.key}
              onClick={() => setRange(r.key)}
              className={`ai-usage-range ${range === r.key ? 'is-active' : ''}`}
            >
              {r.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="ai-usage-refresh"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label="Refresh AI usage"
          title="Refresh"
        >
          <RefreshIcon width={13} height={13} />
        </button>
      </div>

      <div className="ai-usage-metrics">
        <div className="ai-usage-metric">
          <span className="ai-usage-metric-label">Estimated cost</span>
          <strong className="ai-usage-metric-value">{fmtCostShort(totals.costUsd)}</strong>
        </div>
        <div className="ai-usage-metric">
          <span className="ai-usage-metric-label">Total tokens</span>
          <strong className="ai-usage-metric-value">{fmtTokensShort(totals.totalTokens)}</strong>
        </div>
      </div>

      {budget > 0 && (
        <div className="ai-usage-budget">
          <div className="ai-usage-budget-head">
            <span>Monthly budget</span>
            <span className="tabular">
              {fmtCostShort(monthCost)} of ${budget.toFixed(2)}
            </span>
          </div>
          <div className="ai-usage-budget-track">
            <div
              className={`ai-usage-budget-fill ${usage.overBudget ? 'is-over' : usage.nearBudget ? 'is-near' : ''}`}
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>
      )}

      {usage.overBudget && (
        <p className="ai-usage-alert is-over">
          Estimated monthly budget reached. New AI requests are paused until you raise it or the
          month resets.
        </p>
      )}
      {!usage.overBudget && usage.nearBudget && (
        <p className="ai-usage-alert is-near">Approaching your monthly budget.</p>
      )}

      <UsageChart daily={daily} rangeLabel={rangeLabel} limited={range === 'all'} />

      <details className="ai-usage-details">
        <summary>
          <span>Show details</span>
        </summary>
        <div className="ai-usage-detail-grid">
          <div className="ai-usage-detail">
            <span>Input tokens</span>
            <span className="tabular">{fmtTokensFull(totals.promptTokens)}</span>
          </div>
          <div className="ai-usage-detail">
            <span>Output tokens</span>
            <span className="tabular">{fmtTokensFull(totals.completionTokens)}</span>
          </div>
          <div className="ai-usage-detail">
            <span>Requests</span>
            <span className="tabular">{requestsKnown ? fmtTokensFull(totals.requests) : '—'}</span>
          </div>
          {requestsKnown && totals.unknownUsageRequests > 0 && (
            <div className="ai-usage-detail">
              <span>Calls with incomplete token counts</span>
              <span className="tabular">{fmtTokensFull(totals.unknownUsageRequests)}</span>
            </div>
          )}
        </div>

        <div className="ai-usage-breakdown">
          <span className="ai-usage-breakdown-title">Usage by period</span>
          {([
            ['Today', usage.today ?? EMPTY],
            ['Last 7 days', usage.last7Days ?? EMPTY],
            ['Last 30 days', usage.last30Days ?? EMPTY],
            ['This month', usage.monthToDate ?? EMPTY]
          ] as const).map(([label, t]) => (
            <div key={label} className="ai-usage-breakdown-row">
              <span>{label}</span>
              <span className="tabular">
                {fmtTokensFull(t.totalTokens)} tok · {fmtCostFull(t.costUsd)}
              </span>
            </div>
          ))}
          <div className="ai-usage-breakdown-row is-alltime">
            <span>All time</span>
            <span className="tabular">
              {fmtTokensFull(usage.totalPromptTokens + usage.totalCompletionTokens)} tok · {fmtCostFull(usage.totalCostUsd)}
            </span>
          </div>
        </div>

        <p className="ai-usage-note">
          Usage is grouped by your local calendar day. Token counts come from the provider response;
          costs are local estimates based on your configured prices and may differ from official
          billing. The monthly budget is therefore an estimate, not an exact billing cap. Calls with
          missing usage metadata are counted, but missing tokens are not estimated.
        </p>
      </details>
    </section>
  )
}
