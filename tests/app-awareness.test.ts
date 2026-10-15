import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setupDb } from './helpers'
import { getDb } from '../src/main/db'
import * as tasks from '../src/main/db/tasks'
import * as feedDb from '../src/main/db/feeds'
import * as convos from '../src/main/assistant/conversations'
import { createChatService } from '../src/main/assistant/chatService'
import {
  awarenessPrompt,
  getAppAwareness,
  getIntegrationStatus,
  listCapabilities,
  sanitizeIntegrationError
} from '../src/main/assistant/awareness'
import { executeTool, TOOL_DEFINITIONS, toOpenAITools } from '../src/main/assistant/tools'
import { listProposals } from '../src/main/assistant/approvals'
import type { ChatStreamEvent } from '../src/shared/types'

let ctx: ReturnType<typeof setupDb>
beforeEach(() => { ctx = setupDb() })
afterEach(() => { getDb().close(); ctx.cleanup() })

// ---- Minimal chat harness (real service + SSE parser, mocked provider) ----

interface Body {
  messages: { role: string; content: string | null }[]
  tools: { function: { name: string } }[]
  tool_choice: unknown
}
const packet = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`
function stream(delta: unknown, reason: string): Response {
  return new Response(
    packet({ choices: [{ delta, finish_reason: reason }], usage: { prompt_tokens: 3, completion_tokens: 2 } }) +
      'data: [DONE]\n\n'
  )
}
const call = (name: string, args: unknown) =>
  stream({ tool_calls: [{ index: 0, id: randomUUID(), type: 'function', function: { name, arguments: JSON.stringify(args) } }] }, 'tool_calls')
const interpreted = (plan: unknown) => () => call('interpret_task_request', plan)
const answer = (text: string) => stream({ content: text }, 'stop')
type Reply = (body: Body) => Response
function harness(replies: Reply[]) {
  const events: ChatStreamEvent[] = [], bodies: Body[] = []
  let onTerminal: (() => void) | undefined
  const service = createChatService({
    prepareConfig: () => ({ apiKey: 'synthetic', model: 'mock', maxOutputTokens: 500, priceInPerMTok: 1, priceOutPerMTok: 2 }),
    timeoutMs: 2000,
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as Body
      bodies.push(body)
      assert.ok(replies.length, 'unexpected provider call')
      return replies.shift()!(body)
    }
  })
  service.setChatEventListener((event) => {
    events.push(event)
    if (event.type === 'done' || event.type === 'error') onTerminal?.()
  })
  return {
    events,
    bodies,
    async send(c: number, text: string): Promise<string> {
      const complete = new Promise<void>((resolve) => { onTerminal = resolve })
      const { requestId } = service.sendMessage(c, text)
      await complete
      const terminal = events.find(
        (e) => e.requestId === requestId && (e.type === 'done' || e.type === 'error')
      ) as Extract<ChatStreamEvent, { type: 'done' | 'error' }>
      assert.equal(terminal.type, 'done')
      return (terminal as Extract<ChatStreamEvent, { type: 'done' }>).content
    }
  }
}
const readOnly = (body: Body): void => {
  assert.equal(body.tools.some((t) => t.function.name.startsWith('propose_')), false)
}
const noProposals = (c: number): void => assert.deepEqual(listProposals(c), [])

// ---- Capability reporting ----

test('capability registry reports implemented features accurately', () => {
  const caps = listCapabilities()
  const ids = new Set(caps.map((c) => c.id))
  for (const id of ['read_tasks', 'create_task', 'update_task', 'complete_task', 'approval_history', 'brightspace_ics']) {
    assert.ok(ids.has(id), `expected supported capability ${id}`)
  }
  const awareness = getAppAwareness({ channel: 'prod' })
  assert.equal(awareness.app.name, 'Donny')
  assert.equal(awareness.app.environment, 'production')
  assert.equal(awareness.approvalRequired.length, 4, 'Space creation and create/update/complete require approval')
  assert.ok(awareness.approvalRequired.every((s) => /approval card/i.test(s) || /requires/i.test(s)))
  assert.ok(awareness.supported.some((s) => /create a task/i.test(s)))
})

test('unsupported feature reporting covers recurrence, deletion, bulk and OAuth', () => {
  const awareness = getAppAwareness()
  const text = awareness.unsupported.join(' | ')
  assert.match(text, /recurring/i)
  assert.match(text, /deleting tasks/i)
  assert.match(text, /bulk/i)
  assert.match(text, /OAuth/i)
  assert.match(text, /without an Approval Card/i)
})

test('development environment is reported from the build channel', () => {
  const awareness = getAppAwareness()
  assert.equal(awareness.app.name, 'Donny Dev')
  assert.equal(awareness.app.environment, 'development')
  assert.match(awareness.app.dataNote, /isolated|separate/i)
})

// ---- Brightspace ICS guidance ----

test('Brightspace guidance describes the real ICS flow and UI labels', () => {
  const prompt = awarenessPrompt()
  assert.match(prompt, /private ICS calendar subscription/i)
  assert.match(prompt, /no OAuth/i)
  assert.match(prompt, /Settings → "Brightspace calendars"/)
  assert.match(prompt, /Add & sync/)
  assert.match(prompt, /intentionally disabled/i)
  assert.match(prompt, /Not supported:.*OAuth sign-?in/i)
})

// ---- Integration status ----

test('missing sync metadata is reported as unknown, not invented', () => {
  const status = getIntegrationStatus()
  assert.equal(status.configured, false)
  assert.equal(status.feedCount, 0)
  assert.equal(status.enabledFeedCount, 0)
  assert.equal(status.lastSuccessfulSyncAt, null)
  assert.equal(status.lastAttemptAt, null)
  assert.equal(status.lastAttemptTracked, false)
  assert.equal(status.lastError, null)
})

test('development sync is disabled; production sync is enabled', () => {
  const dev = getIntegrationStatus({ channel: 'dev' })
  assert.equal(dev.syncDisabledInDev, true)
  assert.equal(dev.automaticSyncEnabled, false)
  assert.equal(dev.environment, 'development')
  const prod = getIntegrationStatus({ channel: 'prod' })
  assert.equal(prod.syncDisabledInDev, false)
  assert.equal(prod.automaticSyncEnabled, true)
  assert.equal(prod.environment, 'production')
})

test('integration status reflects configured feeds and last successful sync', () => {
  const feed = feedDb.createFeed(null, 'ENCRYPTED_SUBSCRIPTION_BLOB', 'Biology calendar')
  feedDb.updateFeedSync(feed.id, {
    lastSyncAt: '2030-02-02T10:00:00.000Z',
    lastSyncCount: 7,
    lastSyncError: null
  })
  const status = getIntegrationStatus()
  assert.equal(status.configured, true)
  assert.equal(status.feedCount, 1)
  assert.equal(status.enabledFeedCount, 1)
  assert.equal(status.lastSuccessfulSyncAt, '2030-02-02T10:00:00.000Z')
  assert.equal(status.lastError, null)
})

// ---- Sanitized errors + no credential leakage ----

test('sanitizeIntegrationError strips URLs, paths and long tokens', () => {
  assert.equal(sanitizeIntegrationError('boom https://calendar.example.edu/f.ics?token=abc123SECRET'), 'boom [link]')
  assert.equal(sanitizeIntegrationError('read /Users/civan/Library/Application Support/secret'), 'read [path]')
  assert.match(sanitizeIntegrationError(`token ${'a'.repeat(40)}`)!, /\[redacted\]/)
  assert.equal(sanitizeIntegrationError(null), null)
  assert.equal(sanitizeIntegrationError('   '), null)
})

test('integration status never leaks URLs, tokens or credentials', () => {
  const feed = feedDb.createFeed(null, 'ENCRYPTED_SUBSCRIPTION_BLOB', 'x')
  feedDb.updateFeedSync(feed.id, {
    lastSyncAt: null,
    lastSyncCount: 0,
    lastSyncError: 'GET https://calendar.example.edu/feed.ics?token=supersecrettoken failed at /Users/civan/secret'
  })
  const json = JSON.stringify(getIntegrationStatus())
  assert.doesNotMatch(json, /https?:\/\//)
  assert.doesNotMatch(json, /supersecrettoken/i)
  assert.doesNotMatch(json, /ENCRYPTED_SUBSCRIPTION_BLOB/)
  assert.doesNotMatch(json, /\/Users\//)
  assert.match(json, /\[link\]|\[path\]|\[redacted\]/)

  const toolResult = executeTool('get_integration_status', {})
  assert.equal(toolResult.ok, true)
  const toolJson = JSON.stringify(toolResult.data)
  assert.doesNotMatch(toolJson, /https?:\/\//)
  assert.doesNotMatch(toolJson, /supersecrettoken/i)
})

// ---- Chat integration ----

test('reply phase receives authoritative awareness and read-only tools', async () => {
  const c = convos.createConversation().id
  const before = tasks.listTasks()
  const h = harness([
    interpreted({ kind: 'information', language: 'en' }),
    (body) => {
      readOnly(body)
      const sys = body.messages[0].content ?? ''
      assert.match(sys, /Application awareness/)
      assert.match(sys, /Not supported:.*recurring/i)
      assert.match(sys, /Approval Card/)
      return call('get_capabilities', {})
    },
    (body) => {
      const data = JSON.parse(body.messages.at(-1)!.content!) as { app: { environment: string }; unsupported: string[] }
      assert.equal(data.app.environment, 'development')
      assert.ok(data.unsupported.some((s) => /recurring/i.test(s)))
      return answer('I can read and manage your tasks (with approval), but recurring tasks are not supported.')
    }
  ])
  const reply = await h.send(c, 'What can you do?')
  assert.match(reply, /recurring tasks are not supported/i)
  noProposals(c)
  assert.deepEqual(tasks.listTasks(), before)
})

test('capability questions never create an Approval Card', async () => {
  const c = convos.createConversation().id
  for (const q of ['Can you create recurring meetings?', 'Can you edit my tasks without approval?', 'Are you running in development mode?']) {
    const h = harness([
      interpreted({ kind: 'information', language: 'en' }),
      () => answer('Read-only answer.')
    ])
    await h.send(c, q)
    noProposals(c)
    assert.equal(h.events.some((e) => e.type === 'proposal'), false)
  }
  noWrites(c)
})

test('integration status question stays read-only and creates no card', async () => {
  const c = convos.createConversation().id
  const h = harness([
    interpreted({ kind: 'information', language: 'en' }),
    (body) => { readOnly(body); return call('get_integration_status', {}) },
    (body) => {
      const data = JSON.parse(body.messages.at(-1)!.content!) as { integration: { configured: boolean; oauthSupported: boolean } }
      assert.equal(data.integration.configured, false)
      assert.equal(data.integration.oauthSupported, false)
      return answer('Brightspace is not connected yet.')
    }
  ])
  const reply = await h.send(c, 'Is my Brightspace connected?')
  assert.match(reply, /not connected/i)
  noProposals(c)
  noWrites(c)
})

function noWrites(c: number): void {
  assert.deepEqual(listProposals(c), [])
}

// ---- Existing AI Actions preserved ----

test('AI action tools are intact and awareness tools are read-only', () => {
  const names = toOpenAITools().map((t) => t.function.name)
  for (const n of ['propose_create_task', 'propose_update_task', 'propose_complete_task']) {
    assert.ok(names.includes(n), `missing ${n}`)
  }
  for (const n of ['get_capabilities', 'get_integration_status']) {
    assert.ok(names.includes(n), `missing ${n}`)
    assert.equal(TOOL_DEFINITIONS.find((d) => d.name === n)!.requiresApproval, false)
  }
})

test('a genuine action request still produces a pending proposal', async () => {
  const c = convos.createConversation().id
  const h = harness([
    interpreted({ kind: 'action', language: 'en', actionType: 'create_task', fields: { title: 'Awareness Check', dueDate: '2030-04-04' } })
  ])
  await h.send(c, 'Add a task called Awareness Check for 2030-04-04')
  const proposals = listProposals(c)
  assert.equal(proposals.length, 1)
  assert.equal(proposals[0].status, 'pending')
  assert.equal(tasks.listTasks().length, 0)
})
