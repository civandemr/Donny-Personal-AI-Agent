import { decryptApiKey, getAIConfigRow, getAIReadiness } from './aiConfig'
import { createChatService } from './chatService'
import { assertBudgetAvailable } from './usage'

const service = createChatService({
  prepareConfig: () => {
    const readiness = getAIReadiness()
    if (!readiness.ready) throw new Error(readiness.reason)
    const config = getAIConfigRow()
    const apiKey = decryptApiKey(config.apiKeyEnc)
    if (!apiKey) throw new Error('Stored API key cannot be read')
    return { ...config, apiKey }
  },
  // Centralized budget policy: re-checked before every billable model call, so a
  // multi-call turn cannot push spend past the estimate. Includes usage from
  // failed calls and connection tests.
  assertBudget: assertBudgetAvailable
})

export const { sendMessage, cancelRequest, setChatEventListener } = service
