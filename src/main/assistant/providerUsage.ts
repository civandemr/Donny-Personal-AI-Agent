import { randomUUID } from 'node:crypto'
import { recordUsage } from './usageStore'
import type { StreamUsage } from './deepseek'

export interface UsagePrices { priceInPerMTok: number; priceOutPerMTok: number }

/** Allocate once before dispatch; callbacks and persistence retries share it. */
export function beginProviderUsage(conversationId: number | null, model: string, prices: UsagePrices) {
  const requestKey = randomUUID()
  const at = new Date()
  const known: StreamUsage = { promptTokens: null, completionTokens: null }
  const onUsage = (usage: StreamUsage): void => {
    known.promptTokens = usage.promptTokens ?? known.promptTokens
    known.completionTokens = usage.completionTokens ?? known.completionTokens
    const cost = ((known.promptTokens ?? 0) * prices.priceInPerMTok +
      (known.completionTokens ?? 0) * prices.priceOutPerMTok) / 1_000_000
    recordUsage(conversationId, model, known.promptTokens, known.completionTokens,
      Math.round(cost * 1_000_000) / 1_000_000, { requestKey, at })
  }
  onUsage(known)
  return { requestKey, onUsage }
}
