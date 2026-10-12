import { decryptApiKey, getAIConfigRow, getAIReadiness } from './aiConfig'
import { createChatService } from './chatService'
import { getUsageSummary } from './usage'

const service = createChatService({
  prepareConfig: () => {
    const readiness = getAIReadiness()
    if (!readiness.ready) throw new Error(readiness.reason)
    const config = getAIConfigRow()
    const apiKey = decryptApiKey(config.apiKeyEnc)
    if (!apiKey) throw new Error('Stored API key cannot be read')
    // Includes known usage from failed calls and connection tests. This is a
    // per-turn budget check, not a reservation against future provider billing.
    const usage = getUsageSummary()
    if (usage.overBudget) throw new Error(
      `You've reached your monthly AI budget of $${usage.budgetUsd.toFixed(2)}. Raise it in Settings → AI Provider, or wait until next month. Your chats are safe.`
    )
    return { ...config, apiKey }
  }
})

export const { sendMessage, cancelRequest, setChatEventListener } = service
