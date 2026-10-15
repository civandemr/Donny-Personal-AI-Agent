/**
 * Per-conversation streaming state.
 *
 * A response stream is identified by (conversationId, requestId). The renderer
 * keeps one entry per in-flight conversation so that switching conversations,
 * starting a new chat, or clearing/deleting a conversation can never leave
 * another conversation's composer locked or its streaming text/tool indicator
 * stranded.
 *
 * Pure and framework-free so it can be unit-tested without React or Electron.
 * The provider subscribes to it with `useSyncExternalStore`.
 */

export interface ConversationStream {
  requestId: string
  text: string
  pendingTool: string | null
}

export type ConversationStreamsSnapshot = Readonly<Record<number, ConversationStream>>

export interface ConversationStreams {
  getSnapshot(): ConversationStreamsSnapshot
  subscribe(listener: () => void): () => void
  /** Begin (or restart, superseding) a response for a conversation. */
  started(conversationId: number, requestId: string): void
  /** Append streamed text. A late delta for a superseded request is ignored. */
  delta(conversationId: number, requestId: string, text: string): void
  /** Record tool activity. A late tool event for a superseded request is ignored. */
  tool(conversationId: number, requestId: string, name: string): void
  /** End a conversation's stream, returning its text for partial recovery. */
  finish(conversationId: number): ConversationStream | null
  /** Drop one conversation's stream (clear/delete). Late events cannot revive it. */
  drop(conversationId: number): void
  /** Drop every stream (e.g. a fresh chat). */
  reset(): void
}

export function createConversationStreams(): ConversationStreams {
  let snapshot: ConversationStreamsSnapshot = {}
  const listeners = new Set<() => void>()

  const notify = (): void => {
    listeners.forEach((listener) => listener())
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    started(conversationId, requestId) {
      snapshot = { ...snapshot, [conversationId]: { requestId, text: '', pendingTool: null } }
      notify()
    },
    delta(conversationId, requestId, text) {
      const current = snapshot[conversationId]
      if (!current || current.requestId !== requestId) return
      snapshot = {
        ...snapshot,
        [conversationId]: { requestId, text: current.text + text, pendingTool: null }
      }
      notify()
    },
    tool(conversationId, requestId, name) {
      const current = snapshot[conversationId]
      if (!current || current.requestId !== requestId) return
      snapshot = { ...snapshot, [conversationId]: { ...current, pendingTool: name } }
      notify()
    },
    finish(conversationId) {
      const current = snapshot[conversationId]
      if (!current) return null
      const next = { ...snapshot }
      delete next[conversationId]
      snapshot = next
      notify()
      return current
    },
    drop(conversationId) {
      if (!(conversationId in snapshot)) return
      const next = { ...snapshot }
      delete next[conversationId]
      snapshot = next
      notify()
    },
    reset() {
      if (Object.keys(snapshot).length === 0) return
      snapshot = {}
      notify()
    }
  }
}
