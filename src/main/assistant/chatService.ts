import { randomUUID } from 'node:crypto'
import type { ChatStreamEvent } from '../../shared/types'
import { invalidateClarification } from './actionDialogue'
import { runConversationTurn } from './chatFlow'
import { streamChatCompletion } from './deepseek'
import { beginProviderUsage, type UsagePrices } from './providerUsage'
import { RequestRegistry } from './requestRegistry'

interface ChatConfig extends UsagePrices { apiKey: string; model: string; maxOutputTokens: number }
type StopReason = 'cancelled' | 'timeout' | 'superseded'
type TerminalEvent = Extract<ChatStreamEvent, { type: 'done' | 'error' }>

/** Real chat lifecycle, with provider/config injection for synthetic integration tests. */
export function createChatService(deps: {
  prepareConfig: () => ChatConfig
  /** Throws when the configured budget is exhausted. Checked before every billable model request. */
  assertBudget?: () => void
  fetchImpl?: typeof fetch
  timeoutMs?: number
}) {
  const requests = new RequestRegistry()
  const assertBudget = deps.assertBudget ?? ((): void => {})
  const active = new Map<number, { stop: (reason: StopReason) => void }>()
  let listener: ((event: ChatStreamEvent) => void) | null = null

  function sendMessage(conversationId: number, text: string): { requestId: string } {
    active.get(conversationId)?.stop('superseded')
    const requestId = randomUUID()
    const { controller, isCurrent } = requests.begin(conversationId)
    let terminal = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const finish = (event: TerminalEvent): void => {
      if (terminal) return
      terminal = true
      clearTimeout(timer)
      requests.finish(conversationId, controller)
      if (active.get(conversationId) === entry) active.delete(conversationId)
      listener?.(event)
    }
    const entry = { stop: (reason: StopReason) => { if (!terminal) controller.abort(reason) } }
    active.set(conversationId, entry)
    controller.signal.addEventListener('abort', () => {
      const reason = controller.signal.reason as StopReason
      try { invalidateClarification(conversationId) }
      finally {
        finish({ requestId, conversationId, type: 'error', reason,
          message: reason === 'timeout' ? 'The AI request timed out. Please try again.' :
            reason === 'superseded' ? 'Replaced by a newer request.' : 'Request cancelled.' })
      }
    }, { once: true })
    const emit = (event: ChatStreamEvent): void => {
      if (terminal || !isCurrent()) return
      if (event.type === 'done' || event.type === 'error') finish(event)
      else listener?.(event)
    }
    emit({ requestId, conversationId, type: 'started' })
    if (!terminal) {
      timer = setTimeout(() => entry.stop('timeout'), deps.timeoutMs ?? 90_000)
      void run()
    }
    return { requestId }

    async function run(): Promise<void> {
      try {
        const config = deps.prepareConfig()
        assertBudget()
        await runConversationTurn({ conversationId, text, requestId, isCurrent, emit,
          callModel: async ({ phase, messages, tools }) => {
            if (!isCurrent()) throw new Error('Request cancelled')
            // Re-check before every billable call: usage recorded by earlier calls
            // in this same turn is counted, so the turn cannot exceed the budget.
            assertBudget()
            const usage = beginProviderUsage(conversationId, config.model, config)
            const turn = await streamChatCompletion({
              apiKey: config.apiKey, model: config.model, messages, tools,
              toolChoice: phase === 'interpret' ? { type: 'function', function: { name: 'interpret_task_request' } } : undefined,
              maxOutputTokens: config.maxOutputTokens, signal: controller.signal,
              fetchImpl: deps.fetchImpl, onUsage: usage.onUsage,
              onDelta: phase === 'reply' ? delta => emit({ requestId, conversationId, type: 'delta', text: delta }) : undefined
            })
            return { content: turn.content, toolCalls: turn.toolCalls,
              promptTokens: turn.usage.promptTokens, completionTokens: turn.usage.completionTokens }
          }
        })
        if (!terminal) finish({ requestId, conversationId, type: 'error', message: 'The request ended without a response. Please try again.' })
      } catch (err) {
        if (!terminal) finish({ requestId, conversationId, type: 'error',
          message: err instanceof Error ? err.message : 'Something went wrong contacting the AI provider' })
      }
    }
  }

  return {
    sendMessage,
    cancelRequest(conversationId: number): void {
      const current = active.get(conversationId)
      if (current) current.stop('cancelled')
      else invalidateClarification(conversationId)
    },
    setChatEventListener(fn: (event: ChatStreamEvent) => void): void { listener = fn }
  }
}
