import { getDb } from '../db'
import { localDateKey, type UsageRecord } from './usageStats'

/**
 * One row per provider call, updated as provider metadata arrives. Unknown
 * counts have explicit flags; zero is only known when the provider reports it.
 * The stable request key makes repeated metadata / persistence retries safe.
 */

export interface RecordUsageOptions {
  /** Timestamp to attribute the request to (defaults to now). */
  at?: Date
  /** Unique id for the API request; guards against duplicate accounting. */
  requestKey?: string
}

function tokenCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

function positiveNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

export function recordUsage(
  conversationId: number | null,
  model: string,
  promptTokens: number | null,
  completionTokens: number | null,
  costUsd: number,
  opts: RecordUsageOptions = {}
): boolean {
  const prompt = tokenCount(promptTokens)
  const completion = tokenCount(completionTokens)
  const cost = positiveNumber(costUsd)

  const at = opts.at ?? new Date()
  const result = getDb()
    .prepare(
      `INSERT INTO ai_usage
       (conversation_id, model, prompt_tokens, completion_tokens, cost_usd, created_at, local_date, request_key,
        prompt_tokens_known, completion_tokens_known)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(request_key) DO UPDATE SET
         prompt_tokens = MAX(ai_usage.prompt_tokens, excluded.prompt_tokens),
         completion_tokens = MAX(ai_usage.completion_tokens, excluded.completion_tokens),
         prompt_tokens_known = MAX(ai_usage.prompt_tokens_known, excluded.prompt_tokens_known),
         completion_tokens_known = MAX(ai_usage.completion_tokens_known, excluded.completion_tokens_known),
         cost_usd = MAX(ai_usage.cost_usd, excluded.cost_usd)
       WHERE excluded.prompt_tokens > ai_usage.prompt_tokens
          OR excluded.completion_tokens > ai_usage.completion_tokens
          OR excluded.prompt_tokens_known > ai_usage.prompt_tokens_known
          OR excluded.completion_tokens_known > ai_usage.completion_tokens_known
          OR excluded.cost_usd > ai_usage.cost_usd`
    )
    .run(
      conversationId,
      model,
      prompt ?? 0,
      completion ?? 0,
      cost,
      at.toISOString(),
      localDateKey(at),
      opts.requestKey ?? null,
      prompt === null ? 0 : 1,
      completion === null ? 0 : 1
    )
  return Number(result.changes) > 0
}

interface UsageRow {
  created_at: string
  local_date: string | null
  prompt_tokens: number
  completion_tokens: number
  cost_usd: number
  prompt_tokens_known: number
  completion_tokens_known: number
}

export function queryUsageRecords(): UsageRecord[] {
  const rows = getDb()
    .prepare(
      'SELECT created_at, local_date, prompt_tokens, completion_tokens, cost_usd, prompt_tokens_known, completion_tokens_known FROM ai_usage'
    )
    .all() as unknown as UsageRow[]
  return rows.map((row) => ({
    createdAt: row.created_at,
    localDate: row.local_date,
    promptTokens: row.prompt_tokens_known === 1 ? row.prompt_tokens : null,
    completionTokens: row.completion_tokens_known === 1 ? row.completion_tokens : null,
    costUsd: row.cost_usd
  }))
}
