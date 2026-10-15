import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createConversationStreams } from '../src/renderer/src/lib/conversationStreams'
import { ChatEventGate } from '../src/renderer/src/lib/chatEventGate'
import type { ChatStreamEvent } from '../src/shared/types'
import type { ConversationStreamsSnapshot } from '../src/renderer/src/lib/conversationStreams'

function activeView(snapshot: ConversationStreamsSnapshot, activeId: number | null) {
  const stream = activeId != null ? snapshot[activeId] : undefined
  return {
    streaming: stream != null,
    text: stream?.text ?? '',
    pendingTool: stream?.pendingTool ?? null
  }
}

function started(conversationId: number, requestId: string): ChatStreamEvent {
  return { type: 'started', conversationId, requestId }
}
function delta(conversationId: number, requestId: string, text: string): ChatStreamEvent {
  return { type: 'delta', conversationId, requestId, text }
}
function tool(conversationId: number, requestId: string, name: string): ChatStreamEvent {
  return { type: 'tool', conversationId, requestId, name }
}
function done(conversationId: number, requestId: string): ChatStreamEvent {
  return { type: 'done', conversationId, requestId, messageId: 1, content: 'done' }
}
function error(conversationId: number, requestId: string): ChatStreamEvent {
  return { type: 'error', conversationId, requestId, message: 'x', reason: 'cancelled' }
}

test('streaming state is scoped per conversation and survives switching', () => {
  const streams = createConversationStreams()
  streams.started(1, 'r1')
  streams.delta(1, 'r1', 'Hello ')
  streams.delta(1, 'r1', 'world')

  // Switch to another conversation mid-stream (its own response starts).
  streams.started(2, 'r2')
  streams.delta(2, 'r2', 'other')

  // The first conversation's stream is untouched by the switch.
  assert.deepEqual(activeView(streams.getSnapshot(), 1), {
    streaming: true,
    text: 'Hello world',
    pendingTool: null
  })
  assert.equal(activeView(streams.getSnapshot(), 2).streaming, true)

  // Returning to the original conversation shows its original in-flight text.
  assert.equal(activeView(streams.getSnapshot(), 1).text, 'Hello world')
})

test('finishing one conversation never clears another in-flight stream', () => {
  const streams = createConversationStreams()
  streams.started(1, 'r1')
  streams.started(2, 'r2')
  streams.delta(2, 'r2', 'keep me')

  streams.finish(1)

  assert.equal(streams.getSnapshot()[1], undefined)
  assert.deepEqual(activeView(streams.getSnapshot(), 2), {
    streaming: true,
    text: 'keep me',
    pendingTool: null
  })
})

test('late events for a stale request are ignored (no wrong-conversation write)', () => {
  const gate = new ChatEventGate()
  const streams = createConversationStreams()

  assert.equal(gate.accept(started(1, 'r1')), true)
  streams.started(1, 'r1')
  streams.delta(1, 'r1', 'first')

  // A newer request supersedes r1 in the same conversation.
  assert.equal(gate.accept(started(1, 'r2')), true)
  streams.started(1, 'r2')

  // Late delta and terminal from r1 must not clobber r2.
  assert.equal(gate.accept(delta(1, 'r1', 'STALE')), false)
  streams.delta(1, 'r1', 'STALE')
  streams.finish(1)

  // r2's stream is gone only because finish() removed the current stream;
  // the stale r1 delta never mutated r2's text.
  assert.equal(streams.getSnapshot()[1], undefined)
})

test('a superseded request terminal never finishes the newer request', () => {
  const gate = new ChatEventGate()
  const streams = createConversationStreams()

  gate.accept(started(1, 'r1'))
  streams.started(1, 'r1')
  gate.accept(started(1, 'r2'))
  streams.started(1, 'r2')
  streams.delta(1, 'r2', 'newer')

  // The r1 terminal is rejected by the gate, so the r2 stream stays live.
  assert.equal(gate.accept(error(1, 'r1')), false)
  assert.equal(activeView(streams.getSnapshot(), 1).text, 'newer')
  assert.equal(activeView(streams.getSnapshot(), 1).streaming, true)
})

test('deleting a conversation mid-stream drops its state and late events cannot revive it', () => {
  const streams = createConversationStreams()
  streams.started(5, 'r1')
  streams.delta(5, 'r1', 'partial')

  streams.drop(5)
  assert.equal(streams.getSnapshot()[5], undefined)

  // Late delta/tool/done after deletion are no-ops.
  streams.delta(5, 'r1', 'late')
  streams.tool(5, 'r1', 'find_tasks')
  assert.equal(streams.finish(5), null)
  assert.equal(streams.getSnapshot()[5], undefined)
})

test('clearing a conversation mid-stream stops the indicator and ignores late events', () => {
  const streams = createConversationStreams()
  streams.started(3, 'r1')
  streams.delta(3, 'r1', 'answer fragment')

  streams.drop(3)
  assert.equal(activeView(streams.getSnapshot(), 3).streaming, false)
  assert.equal(activeView(streams.getSnapshot(), 3).text, '')

  streams.delta(3, 'r1', 'ignored')
  assert.equal(activeView(streams.getSnapshot(), 3).streaming, false)
})

test('pending tool indicator is cleared by the next delta and by finish', () => {
  const streams = createConversationStreams()
  streams.started(1, 'r1')
  streams.tool(1, 'r1', 'find_tasks')
  assert.equal(activeView(streams.getSnapshot(), 1).pendingTool, 'find_tasks')

  streams.delta(1, 'r1', 'Let me check')
  assert.equal(activeView(streams.getSnapshot(), 1).pendingTool, null)

  streams.tool(1, 'r1', 'get_calendar_events')
  streams.finish(1)
  assert.equal(streams.getSnapshot()[1], undefined)
})

test('starting a new chat during streaming clears only the departed conversation', () => {
  const streams = createConversationStreams()
  streams.started(1, 'r1')
  streams.delta(1, 'r1', 'in progress')
  streams.started(2, 'r2')

  // newChat: leave conversation 1 and drop its stream; 2 keeps streaming.
  streams.drop(1)
  streams.started(3, 'r3') // the fresh conversation's response

  assert.equal(streams.getSnapshot()[1], undefined)
  assert.equal(activeView(streams.getSnapshot(), 2).streaming, true)
  assert.equal(activeView(streams.getSnapshot(), 3).streaming, true)
})

test('reset drops every stream for a hard restart', () => {
  const streams = createConversationStreams()
  streams.started(1, 'r1')
  streams.started(2, 'r2')
  streams.reset()
  assert.deepEqual(streams.getSnapshot(), {})
})

test('store notifies subscribers only on real state changes', () => {
  const streams = createConversationStreams()
  let notifications = 0
  streams.subscribe(() => {
    notifications++
  })
  streams.started(1, 'r1')
  streams.delta(1, 'r1', 'a')
  // A stale delta for a wrong request id does not notify.
  streams.delta(1, 'rX', 'ignored')
  streams.drop(999) // dropping a missing stream does not notify
  assert.equal(notifications, 2)
})
