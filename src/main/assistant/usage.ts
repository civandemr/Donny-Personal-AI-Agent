import { getDb } from '../db'
import type { AIUsageSummary } from '../../shared/types'
import { getAIConfigRow } from './aiConfig'

export function computeCostUsd(promptTokens: number, completionTokens: number): number {
  const r = getAIConfigRow()
  const cost =
    (promptTokens / 1_000_000) * r.priceInPerMTok +
    (completionTokens / 1_000_000) * r.priceOutPerMTok
  return Math.round(cost * 1_000_000) / 1_000_000
}

export function recordUsage(
  conversationId: number | null,
  model: string,
  promptTokens: number,
  completionTokens: number,
  costUsd: number
): void {
  getDb()
    .prepare(
      'INSERT INTO ai_usage (conversation_id, model, prompt_tokens, completion_tokens, cost_usd, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(conversationId, model, promptTokens, completionTokens, costUsd, new Date().toISOString())
}

interface Totals {
  p: number
  c: number
  cost: number
}

function sumQuery(whereSql: string, param: string | null): Totals {
  const row = getDb()
    .prepare(
      `SELECT COALESCE(SUM(prompt_tokens),0) p, COALESCE(SUM(completion_tokens),0) c, COALESCE(SUM(cost_usd),0) cost FROM ai_usage ${whereSql}`
    )
    .get(...(param ? [param] : [])) as unknown as Totals
  return row
}

export function getUsageSummary(): AIUsageSummary {
  const config = getAIConfigRow()
  const total = sumQuery('', null)
  const now = new Date()
  const month = `${now.getFullYear()}-${now.getMonth() + 1 < 10 ? '0' : ''}${now.getMonth() + 1}`
  const monthRows = sumQuery('WHERE created_at LIKE ?', `${month}%`)

  const budget = config.monthlyBudgetUsd
  const monthCost = monthRows.cost
  return {
    totalPromptTokens: total.p,
    totalCompletionTokens: total.c,
    totalCostUsd: Math.round(total.cost * 1_000_000) / 1_000_000,
    monthCostUsd: Math.round(monthCost * 1_000_000) / 1_000_000,
    month,
    budgetUsd: budget,
    nearBudget: budget > 0 && monthCost >= budget * 0.8 && monthCost < budget,
    overBudget: budget > 0 && monthCost >= budget
  }
}
