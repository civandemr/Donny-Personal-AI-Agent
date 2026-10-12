import { useMemo, useState } from 'react'
import type { AIUsageSummary, DailyUsagePoint, UsageTotals } from '@shared/types'
import { Button } from './ui'
import { RefreshIcon } from './Icon'

interface AIUsageSectionProps {
  usage: AIUsageSummary
  onRefresh: () => void
}

const EMPTY: UsageTotals = {
  promptTokens: 0,
  completionTokens: 0,
  totalTokens: 0,
  costUsd: 0,
  requests: 0,
  unknownUsageRequests: 0
}

function fmtTokens(n: number): string {
  return n.toLocaleString()
}

function fmtCost(n: number): string {
  return `$${n.toFixed(4)}`
}

function StatCard({ label, totals }: { label: string; totals: UsageTotals }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-2.5">
      <p className="text-[10px] uppercase tracking-wide text-ink-3">{label}</p>
      <p className="mt-0.5 text-[15px] font-semibold tabular text-ink">
        {fmtTokens(totals.totalTokens)}
        <span className="ml-1 text-[10px] font-normal text-ink-3">tokens</span>
      </p>
      {totals.unknownUsageRequests > 0 && <p className="mt-0.5 text-[10px] text-ink-3">
        {totals.unknownUsageRequests} calls with incomplete token counts
      </p>}
      <p className="mt-0.5 text-[10px] tabular text-ink-3">
        in {fmtTokens(totals.promptTokens)} · out {fmtTokens(totals.completionTokens)}
      </p>
      <p className="mt-0.5 text-[10px] tabular text-ink-2">
        est. {fmtCost(totals.costUsd)} · {totals.requests} req
      </p>
    </div>
  )
}

function UsageChart({ daily }: { daily: DailyUsagePoint[] }) {
  const [metric, setMetric] = useState<'tokens' | 'cost'>('tokens')
  const [selected, setSelected] = useState<number | null>(null)

  const values = useMemo(
    () => daily.map((d) => (metric === 'cost' ? d.costUsd : d.totalTokens)),
    [daily, metric]
  )
  const max = Math.max(1, ...values)
  const selectedPoint = selected != null ? daily[selected] : undefined

  return (
    <div className="mt-3 rounded-xl border border-line bg-surface p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-ink-3">
          Daily usage · last {daily.length} days
        </span>
        <div className="flex gap-1">
          {(['tokens', 'cost'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMetric(m)}
              className={`rounded-md px-2 py-0.5 text-[10px] font-medium transition-colors ${
                metric === m ? 'bg-white/[0.10] text-ink' : 'text-ink-3 hover:bg-white/[0.05]'
              }`}
            >
              {m === 'tokens' ? 'Tokens' : 'Est. cost'}
            </button>
          ))}
        </div>
      </div>

      <div className="flex h-24 items-end gap-[2px]">
        {daily.map((point, index) => {
          const value = values[index]
          const height = value > 0 ? Math.max(4, Math.round((value / max) * 100)) : 2
          const active = selected === index
          return (
            <button
              key={point.date}
              type="button"
              title={`${point.date} · ${fmtTokens(point.totalTokens)} tokens · est. ${fmtCost(point.costUsd)}`}
              onClick={() => setSelected(active ? null : index)}
              style={{ height: `${height}%` }}
              className={`min-w-0 flex-1 rounded-sm transition-colors ${
                active
                  ? 'bg-[var(--color-accent)]'
                  : value > 0
                    ? 'bg-[var(--color-accent)]/60 hover:bg-[var(--color-accent)]'
                    : 'bg-white/[0.06]'
              }`}
            />
          )
        })}
      </div>

      <div className="mt-1.5 flex items-baseline justify-between text-[10px] tabular text-ink-3">
        <span>{daily[0]?.date.slice(5)}</span>
        {selectedPoint ? (
          <span className="text-ink-2">
            {selectedPoint.date} · {fmtTokens(selectedPoint.totalTokens)} tok · est.{' '}
            {fmtCost(selectedPoint.costUsd)}
          </span>
        ) : (
          <span>{daily[daily.length - 1]?.date.slice(5)}</span>
        )}
      </div>
    </div>
  )
}

export function AIUsageSection({ usage, onRefresh }: AIUsageSectionProps) {
  const budget = usage.budgetUsd
  const monthCost = usage.monthToDate.costUsd
  const percent = budget > 0 ? Math.min(100, (monthCost / budget) * 100) : 0

  return (
    <div className="mt-3 border-t border-line pt-3">
      <div className="mb-2 flex items-center justify-between">
        <h4 className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">AI Usage</h4>
        <Button variant="ghost" size="sm" onClick={onRefresh}>
          <RefreshIcon width={12} height={12} />
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <StatCard label="Today" totals={usage.today ?? EMPTY} />
        <StatCard label="Last 7 days" totals={usage.last7Days ?? EMPTY} />
        <StatCard label="Last 30 days" totals={usage.last30Days ?? EMPTY} />
        <StatCard label="This month" totals={usage.monthToDate ?? EMPTY} />
      </div>

      {budget > 0 && (
        <div className="mt-3 rounded-xl border border-line bg-surface p-3">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-ink-2">Monthly budget</span>
            <span className="tabular text-ink-2">
              est. {fmtCost(monthCost)} of ${budget.toFixed(2)}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
            <div
              className={`h-full rounded-full ${
                usage.overBudget ? 'bg-[#f87171]' : usage.nearBudget ? 'bg-[#fbbf24]' : 'bg-[var(--color-accent)]'
              }`}
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>
      )}

      <UsageChart daily={usage.daily ?? []} />

      {usage.overBudget && (
        <p className="mt-2 text-[11px] text-[#f87171]">
          Estimated monthly spend has reached your configured budget. New AI requests are paused
          until you raise it or the month resets.
        </p>
      )}
      {!usage.overBudget && usage.nearBudget && (
        <p className="mt-2 text-[11px] text-[#fbbf24]">
          Estimated monthly spend is approaching your configured budget.
        </p>
      )}

      <p className="mt-2 text-[10px] text-ink-3">
        Usage is grouped by your local calendar day. Token counts come from the DeepSeek response;
        costs are local estimates based on your configured prices and may differ from official
        billing. Calls with missing usage metadata are counted, but missing tokens are not estimated.
      </p>
    </div>
  )
}
