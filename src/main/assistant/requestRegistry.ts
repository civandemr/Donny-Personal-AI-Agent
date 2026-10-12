/**
 * Tracks the active streaming request per conversation.
 *
 * Prevents controller races: a finishing older request can never delete a newer
 * request's controller, cancellation always targets the current request, and
 * stale requests can be recognised with `isCurrent` so late stream events,
 * messages and proposals are dropped after a clear/delete.
 *
 * Pure and Electron-free so it can be unit-tested directly.
 */
export interface ActiveRequest {
  controller: AbortController
  isCurrent: () => boolean
}

export class RequestRegistry {
  private readonly active = new Map<number, AbortController>()

  begin(conversationId: number): ActiveRequest {
    this.active.get(conversationId)?.abort()
    const controller = new AbortController()
    this.active.set(conversationId, controller)
    return {
      controller,
      isCurrent: () => this.isActive(conversationId, controller)
    }
  }

  isActive(conversationId: number, controller: AbortController): boolean {
    return this.active.get(conversationId) === controller && !controller.signal.aborted
  }

  /** Abort and forget the current request for a conversation (cancel/clear/delete). */
  cancel(conversationId: number): void {
    const controller = this.active.get(conversationId)
    if (!controller) return
    this.active.delete(conversationId)
    controller.abort()
  }

  /** Remove a finished request only if it is still the current one. */
  finish(conversationId: number, controller: AbortController): void {
    if (this.active.get(conversationId) === controller) {
      this.active.delete(conversationId)
    }
  }
}
