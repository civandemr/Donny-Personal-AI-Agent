import type { AIUsageSummary } from '../../shared/types'
import { getAIConfigRow } from './aiConfig'
import { BudgetExceededError, budgetExceededMessage, budgetStatus } from './budget'
import { queryUsageRecords } from './usageStore'
import { localDateKey, round6, summarizeUsage, type UsageRecord } from './usageStats'

export { budgetStatus } from './budget'
export { recordUsage } from './usageStore'
export { BudgetExceededError, isBudgetExceededError } from './budget'

/**
 * Human-readable reason when the estimated month-to-date cost has reached the
 * configured budget, otherwise null. Unlimited/invalid budgets never block.
 */
export function budgetExceededReason(): string | null {
  const summary = getUsageSummary()
  if (!summary.overBudget) return null
  return budgetExceededMessage(summary.budgetUsd)
}

/**
 * Central budget guard. Called immediately before every billable provider
 * request (each model call in a turn, and connection tests) so a turn can never
 * exceed the budget by issuing further calls after it is reached.
 */
export function assertBudgetAvailable(): void {
  const reason = budgetExceededReason()
  if (reason) throw new BudgetExceededError(reason)
}

export function computeCostUsd(promptTokens: number, completionTokens: number): number {
  const r = getAIConfigRow()
  const cost =
    (promptTokens / 1_000_000) * r.priceInPerMTok +
    (completionTokens / 1_000_000) * r.priceOutPerMTok
  return Math.round(cost * 1_000_000) / 1_000_000
}

function lifetimeTotals(records: UsageRecord[]): {
  promptTokens: number
  completionTokens: number
  costUsd: number
} {
  let promptTokens = 0
  let completionTokens = 0
  let costUsd = 0
  for (const record of records) {
    if (typeof record.promptTokens === 'number' && Number.isFinite(record.promptTokens) && record.promptTokens > 0) {
      promptTokens += record.promptTokens
    }
    if (typeof record.completionTokens === 'number' && Number.isFinite(record.completionTokens) && record.completionTokens > 0) {
      completionTokens += record.completionTokens
    }
    if (Number.isFinite(record.costUsd) && record.costUsd > 0) {
      costUsd += record.costUsd
    }
  }
  return { promptTokens, completionTokens, costUsd }
}

export function getUsageSummary(): AIUsageSummary {
  const config = getAIConfigRow()
  const now = new Date()
  const records = queryUsageRecords()
  const stats = summarizeUsage(records, now)
  const lifetime = lifetimeTotals(records)
  const status = budgetStatus(stats.monthToDate.costUsd, config.monthlyBudgetUsd)

  return {
    totalPromptTokens: lifetime.promptTokens,
    totalCompletionTokens: lifetime.completionTokens,
    totalCostUsd: round6(lifetime.costUsd),
    monthCostUsd: round6(stats.monthToDate.costUsd),
    month: localDateKey(now).slice(0, 7),
    budgetUsd: status.budgetUsd,
    nearBudget: status.nearBudget,
    overBudget: status.overBudget,
    today: stats.today,
    last7Days: stats.last7Days,
    last30Days: stats.last30Days,
    monthToDate: stats.monthToDate,
    daily: stats.daily
  }
}
