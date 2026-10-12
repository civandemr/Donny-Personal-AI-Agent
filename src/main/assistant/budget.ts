export interface BudgetStatus {
  budgetUsd: number
  nearBudget: boolean
  overBudget: boolean
}

/**
 * Decide whether month-to-date cost reaches the configured budget.
 *
 * Invalid or missing settings (NaN, Infinity, negative, zero, non-number) are
 * treated as "no budget" so a corrupt setting can never lock the user out.
 * Pure and Electron-free so it can be unit-tested directly.
 */
export function budgetStatus(monthCostUsd: number, rawBudgetUsd: number): BudgetStatus {
  const budgetUsd = Number.isFinite(rawBudgetUsd) && rawBudgetUsd > 0 ? rawBudgetUsd : 0
  const cost = Number.isFinite(monthCostUsd) && monthCostUsd > 0 ? monthCostUsd : 0
  return {
    budgetUsd,
    overBudget: budgetUsd > 0 && cost >= budgetUsd,
    nearBudget: budgetUsd > 0 && cost >= budgetUsd * 0.8 && cost < budgetUsd
  }
}
