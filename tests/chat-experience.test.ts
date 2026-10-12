import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import * as React from 'react'
import { createElement } from 'react'
import ReactDOMServer from 'react-dom/server'

// Some React server builds reference a global `React` for owner stacks.
;(globalThis as unknown as { React?: unknown }).React = React
import { setupDb } from './helpers'
import { getDb } from '../src/main/db'
import { updateProfile } from '../src/main/db/profile'
import * as convos from '../src/main/assistant/conversations'
import { createChatService } from '../src/main/assistant/chatService'
import { Markdown, safeMarkdownUrl } from '../src/renderer/src/components/Markdown'
import { approvalStatusPresentation } from '../src/renderer/src/lib/approvalStatus'
import {
  friendlyApprovalError,
  friendlyErrorMessage,
  toolActivityLabel
} from '../src/renderer/src/lib/chatErrors'
import { copyText } from '../src/renderer/src/lib/copy'
import { ChatEventGate } from '../src/renderer/src/lib/chatEventGate'
import type { ApprovalProposal } from '../src/shared/types'

const render = (content: string): string =>
  ReactDOMServer.renderToStaticMarkup(createElement(Markdown, { content }))

// ---- Markdown formatting ----

test('Markdown renders supported formatting', () => {
  const html = render(
    [
      '# Heading',
      '',
      '**Name:** Civan',
      '',
      '- one',
      '- two',
      '',
      '1. first',
      '',
      '`inline`',
      '',
      '```',
      'code block',
      '```',
      '',
      '> quoted',
      '',
      '| A | B |',
      '| - | - |',
      '| 1 | 2 |',
      '',
      '[site](https://example.com)'
    ].join('\n')
  )
  assert.match(html, /<h1>Heading<\/h1>/)
  assert.match(html, /<strong>Name:<\/strong> Civan/)
  assert.match(html, /<ul>/)
  assert.match(html, /<ol>/)
  assert.match(html, /<code>inline<\/code>/)
  assert.match(html, /<pre>/)
  assert.match(html, /<blockquote>/)
  assert.match(html, /<table>/)
  assert.match(html, /href="https:\/\/example\.com"/)
  assert.match(html, /rel="noreferrer noopener"/)
})

test('Markdown rendering is deterministic (consistent after reload)', () => {
  const content = '**bold** and a [link](https://example.com)'
  assert.equal(render(content), render(content))
})

// ---- Unsafe Markdown ----

test('safeMarkdownUrl allows only http(s)', () => {
  assert.equal(safeMarkdownUrl('https://a.test/x'), 'https://a.test/x')
  assert.equal(safeMarkdownUrl('http://a.test'), 'http://a.test')
  assert.equal(safeMarkdownUrl('  https://a.test  '), 'https://a.test')
  assert.equal(safeMarkdownUrl('javascript:alert(1)'), null)
  assert.equal(safeMarkdownUrl('data:text/html,<x>'), null)
  assert.equal(safeMarkdownUrl('file:///etc/passwd'), null)
  assert.equal(safeMarkdownUrl(undefined), null)
})

test('Markdown never renders raw HTML, unsafe links or images', () => {
  const html = render(
    [
      '[x](javascript:alert(1))',
      '',
      '<script>alert(1)</script>',
      '',
      '<img src=x onerror=alert(1)>',
      '',
      '![tracker](https://evil.test/t.png)'
    ].join('\n')
  )
  assert.doesNotMatch(html, /javascript:/i)
  assert.doesNotMatch(html, /<script/i)
  assert.doesNotMatch(html, /<img/i)
  // Raw HTML is escaped to inert text, never rendered as markup.
  assert.match(html, /&lt;script&gt;/)
  assert.match(html, /\[image: tracker\]/)
})

// ---- Approval status presentation ----

test('approval status presentation is authoritative and non-contradictory', () => {
  const pending = approvalStatusPresentation('pending')
  assert.equal(pending.pending, true)
  assert.equal(pending.label, 'Pending')
  assert.match(pending.detail, /not applied yet|nothing changes/i)

  assert.match(approvalStatusPresentation('approved').detail, /applied/i)
  assert.equal(approvalStatusPresentation('approved').pending, false)
  assert.match(approvalStatusPresentation('rejected').detail, /no changes were made/i)
  assert.match(approvalStatusPresentation('expired').detail, /no changes were made/i)
  assert.match(approvalStatusPresentation('failed').detail, /could not be completed/i)
  for (const status of ['approved', 'rejected', 'expired', 'failed'] as ApprovalProposal['status'][]) {
    assert.equal(approvalStatusPresentation(status).pending, false)
  }
})

// ---- Error + activity presentation ----

test('friendly errors hide internal messages and map known failures', () => {
  assert.equal(friendlyErrorMessage('anything', 'cancelled'), 'Request stopped.')
  assert.match(friendlyErrorMessage('x', 'timeout'), /too long/i)
  assert.match(friendlyErrorMessage('Action has an invalid target'), /clarify/i)
  assert.match(friendlyErrorMessage('Invalid task interpretation'), /clarify/i)
  assert.match(friendlyErrorMessage('DeepSeek request failed (HTTP 503)'), /connect/i)
  assert.match(friendlyApprovalError('This proposal has expired'), /expired/i)
  assert.equal(friendlyErrorMessage('A genuinely unexpected thing'), 'A genuinely unexpected thing')
})

test('activity labels never expose internal tool names', () => {
  assert.equal(toolActivityLabel('get_upcoming_deadlines'), 'your upcoming deadlines')
  assert.equal(toolActivityLabel('list_tasks'), 'your tasks')
  assert.equal(toolActivityLabel('get_user_profile'), 'your profile')
  assert.doesNotMatch(toolActivityLabel('some_unknown_tool'), /some_unknown_tool/)
})

// ---- Copy behavior ----

test('copyText writes the original markdown via the clipboard bridge', async () => {
  const writes: string[] = []
  ;(globalThis as unknown as { window: unknown }).window = {
    donny: { clipboard: { writeText: async (t: string) => { writes.push(t) } } }
  }
  try {
    assert.equal(await copyText('   '), false)
    assert.equal(await copyText(''), false)
    assert.equal(await copyText('**bold** [x](https://e.test)'), true)
    assert.deepEqual(writes, ['**bold** [x](https://e.test)'])
  } finally {
    delete (globalThis as unknown as { window?: unknown }).window
  }
})

// ---- Streaming gate: no duplicates, no stale events ----

test('ChatEventGate dedupes terminal events and rejects stale streams', () => {
  const gate = new ChatEventGate()
  assert.equal(gate.accept({ requestId: 'r1', conversationId: 1, type: 'started' }), true)
  assert.equal(gate.accept({ requestId: 'r1', conversationId: 1, type: 'delta', text: 'a' }), true)
  assert.equal(gate.accept({ requestId: 'r1', conversationId: 1, type: 'done', messageId: 1, content: 'a' }), true)
  // Duplicate terminal (would create a second bubble) is rejected.
  assert.equal(gate.accept({ requestId: 'r1', conversationId: 1, type: 'done', messageId: 1, content: 'a' }), false)
  // Late events after completion are rejected.
  assert.equal(gate.accept({ requestId: 'r1', conversationId: 1, type: 'delta', text: 'late' }), false)
  // A new request supersedes the old one.
  assert.equal(gate.accept({ requestId: 'r2', conversationId: 1, type: 'started' }), true)
  assert.equal(gate.accept({ requestId: 'r1', conversationId: 1, type: 'delta', text: 'stale' }), false)
  assert.equal(gate.accept({ requestId: 'r2', conversationId: 1, type: 'error', message: 'cancelled', reason: 'cancelled' }), true)
})

// ---- Chat pipeline: style + language guidance (no cards, no tool leakage) ----

let ctx: ReturnType<typeof setupDb>
beforeEach(() => { ctx = setupDb() })
afterEach(() => { getDb().close(); ctx.cleanup() })

interface Body { messages: { role: string; content: string | null }[]; tools: { function: { name: string } }[] }
const packet = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`
function stream(delta: unknown, reason: string): Response {
  return new Response(packet({ choices: [{ delta, finish_reason: reason }], usage: { prompt_tokens: 3, completion_tokens: 2 } }) + 'data: [DONE]\n\n')
}
const interpreted = (plan: unknown) => () => stream({ tool_calls: [{ index: 0, id: randomUUID(), type: 'function', function: { name: 'interpret_task_request', arguments: JSON.stringify(plan) } }] }, 'tool_calls')
const answer = (text: string) => stream({ content: text }, 'stop')
type Reply = (body: Body) => Response
function harness(replies: Reply[]) {
  const events: { type: string }[] = []
  let onTerminal: (() => void) | undefined
  const service = createChatService({
    prepareConfig: () => ({ apiKey: 'synthetic', model: 'mock', maxOutputTokens: 500, priceInPerMTok: 1, priceOutPerMTok: 2 }),
    timeoutMs: 2000,
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as Body
      assert.ok(replies.length, 'unexpected provider call')
      return replies.shift()!(body)
    }
  })
  service.setChatEventListener((e) => {
    events.push(e)
    if (e.type === 'done' || e.type === 'error') onTerminal?.()
  })
  return {
    events,
    async send(c: number, text: string): Promise<string> {
      const complete = new Promise<void>((resolve) => { onTerminal = resolve })
      const { requestId } = service.sendMessage(c, text)
      await complete
      const terminal = events.find((e) => e.type === 'done' || e.type === 'error')
      assert.equal((terminal as { type: string }).type, 'done')
      return (terminal as unknown as { content: string }).content
    }
  }
}

test('reply prompt carries concise style + language preference, and stays read-only', async () => {
  updateProfile({ preferredLanguage: 'tr' })
  const c = convos.createConversation().id
  let sawProposeTool = true
  const h = harness([
    interpreted({ kind: 'information', language: 'en' }),
    (body) => {
      const sys = body.messages[0].content ?? ''
      assert.match(sys, /Style: concise/i)
      assert.match(sys, /Never mention internal tool names/i)
      assert.match(sys, /saved language preference is Turkish/i)
      sawProposeTool = body.tools.some((t) => t.function.name.startsWith('propose_'))
      return answer('Tamam.')
    }
  ])
  assert.equal(await h.send(c, 'Merhaba'), 'Tamam.')
  assert.equal(sawProposeTool, false, 'reply phase must be read-only')
  assert.equal(h.events.some((e) => e.type === 'proposal'), false)
})
