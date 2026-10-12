import type { ChatStreamEvent } from '../../../shared/types'

/** Only the latest started request can update a conversation's streaming UI. */
export class ChatEventGate {
  private readonly requests = new Map<number, { id: string; terminal: boolean }>()
  accept(event: ChatStreamEvent): boolean {
    if (event.type === 'started') {
      this.requests.set(event.conversationId, { id: event.requestId, terminal: false })
      return true
    }
    let request = this.requests.get(event.conversationId)
    // ChatView may mount after a request started. The main process already
    // suppresses obsolete events; adopt the first observed live request.
    if (!request) {
      request = { id: event.requestId, terminal: false }
      this.requests.set(event.conversationId, request)
    }
    if (request.id !== event.requestId || request.terminal) return false
    if (event.type === 'done' || event.type === 'error') request.terminal = true
    return true
  }
}
