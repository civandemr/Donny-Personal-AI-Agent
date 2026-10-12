import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setupDb } from './helpers'
import { getDb } from '../src/main/db'
import * as convos from '../src/main/assistant/conversations'
import * as tasks from '../src/main/db/tasks'
import { createChatService } from '../src/main/assistant/chatService'
import { loadDialogue } from '../src/main/assistant/actionDialogue'
import { listProposals, approveProposal } from '../src/main/assistant/approvals'
import { testConnection } from '../src/main/assistant/deepseek'
import { beginProviderUsage } from '../src/main/assistant/providerUsage'
import { queryUsageRecords } from '../src/main/assistant/usageStore'
import { summarizeUsage } from '../src/main/assistant/usageStats'
import { budgetStatus } from '../src/main/assistant/budget'
import { ChatEventGate } from '../src/renderer/src/lib/chatEventGate'
import type { ChatStreamEvent } from '../src/shared/types'

let ctx: ReturnType<typeof setupDb>
before(() => { ctx = setupDb() })
after(() => { getDb().close(); ctx.cleanup() })
const config = { apiKey: 'synthetic-key', model: 'mock', maxOutputTokens: 500, priceInPerMTok: 1, priceOutPerMTok: 2 }
const convo = () => convos.createConversation().id
const create = (kind = 'action') => ({ kind, language: 'en', actionType: 'create_task', fields: { title: `Synthetic ${randomUUID()}` } })
const tool = (name: string, args: unknown) => ({ tool_calls: [{ index: 0, id: randomUUID(), type: 'function', function: { name, arguments: JSON.stringify(args) } }] })
const packet = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`
function response(plan: unknown, options: { reason?: string; done?: boolean; usage?: unknown; rawArgs?: string; toolName?: string; id?: string } = {}): Response {
  const delta = tool(options.toolName ?? 'interpret_task_request', plan)
  if (options.rawArgs !== undefined) delta.tool_calls[0].function.arguments = options.rawArgs
  if (options.id !== undefined) delta.tool_calls[0].id = options.id
  return new Response(packet({ choices: [{ delta, finish_reason: options.reason ?? 'tool_calls' }],
    usage: options.usage ?? { prompt_tokens: 10, completion_tokens: 5 } }) + (options.done === false ? '' : 'data: [DONE]\n\n'))
}
const tick = () => new Promise<void>(resolve => setImmediate(resolve))
type Harness = ReturnType<typeof harness>
function harness(replies: Array<() => Response | Promise<Response>>, timeoutMs = 1000) {
  const events: ChatStreamEvent[] = [], bodies: Record<string, unknown>[] = []
  const service = createChatService({ prepareConfig: () => config, timeoutMs,
    fetchImpl: async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)))
      assert.ok(replies.length, 'unexpected provider call')
      return replies.shift()!()
    }
  })
  service.setChatEventListener(e => events.push(e))
  return { service, events, bodies }
}
function terminals(h: Harness, id: string) {
  return h.events.filter(e => e.requestId === id && (e.type === 'done' || e.type === 'error'))
}
async function finished(h: Harness, c: number, text: string) {
  const { requestId } = h.service.sendMessage(c, text)
  for (let i = 0; i < 200 && terminals(h, requestId).length === 0; i++) await tick()
  assert.equal(terminals(h, requestId).length, 1)
  return requestId
}
function usageRows(c: number) {
  return getDb().prepare('SELECT * FROM ai_usage WHERE conversation_id = ? ORDER BY id').all(c)
}

test('real chat service records interpretation and every read/reply call once', async () => {
  const c = convo()
  const h = harness([
    () => response({ kind: 'none', language: 'en' }),
    () => new Response(packet({ choices: [{ delta: tool('list_tasks', {}), finish_reason: 'tool_calls' }], usage: { prompt_tokens: 20, completion_tokens: 7 } }) + 'data: [DONE]\n\n'),
    () => new Response(packet({ choices: [{ delta: { content: 'Synthetic answer' }, finish_reason: 'stop' }], usage: { prompt_tokens: 30, completion_tokens: 9 } }) + 'data: [DONE]\n\n')
  ])
  const id = await finished(h, c, 'What tasks are due?')
  assert.equal(h.bodies.length, 3)
  assert.deepEqual(h.bodies[0].tool_choice, { type: 'function', function: { name: 'interpret_task_request' } })
  const rows = usageRows(c)
  assert.equal(rows.length, 3); assert.equal(new Set(rows.map(r => r.request_key)).size, 3)
  assert.equal(rows.reduce((n, r) => n + Number(r.prompt_tokens), 0), 60)
  assert.equal(rows.reduce((n, r) => n + Number(r.completion_tokens), 0), 21)
  assert.equal(h.events.filter(e => e.type === 'started' && e.requestId === id).length, 1)
})

test('a complete semantic stream creates only a card; task write still needs approval', async () => {
  const c = convo(), plan = create(), h = harness([() => response(plan)])
  await finished(h, c, `Create ${plan.fields.title}`)
  const p = listProposals(c)[0]
  assert.equal(p.status, 'pending'); assert.equal(tasks.listTasks().some(t => t.title === plan.fields.title), false)
  assert.equal(approveProposal(p.id).ok, true); assert.equal(approveProposal(p.id).ok, false)
})

for (const [label, options] of [
  ['premature EOF', { done: false }],
  ['missing finish reason', { reason: '', done: false }],
  ['length truncated', { reason: 'length' }],
  ['wrong finish reason', { reason: 'stop' }],
  ['malformed JSON arguments', { rawArgs: '{"kind":' }],
  ['array arguments', { rawArgs: '[]' }],
  ['unexpected tool', { toolName: 'propose_create_task' }],
  ['missing call ID', { id: '' }]
] as const) {
  test(`semantic output rejected: ${label}`, async () => {
    const c = convo(), plan = create(), h = harness([() => response(plan, options)])
    await finished(h, c, `Create ${plan.fields.title}`)
    assert.equal(listProposals(c).length, 0)
    assert.equal(tasks.listTasks().some(t => t.title === plan.fields.title), false)
    assert.equal(usageRows(c)[0].prompt_tokens, 10, 'known usage survives rejected semantic output')
  })
}

test('multiple tool calls and corrupt SSE frames cannot authorize semantic output', async () => {
  for (const corrupt of [false, true]) {
    const c = convo(), plan = create()
    const delta = tool('interpret_task_request', plan)
    if (!corrupt) delta.tool_calls.push({ ...delta.tool_calls[0], index: 1, id: 'second-call' })
    const h = harness([() => new Response(
      (corrupt ? 'data: {broken-json}\n\n' : '') +
      packet({ choices: [{ delta, finish_reason: 'tool_calls' }] }) + 'data: [DONE]\n\n'
    )])
    await finished(h, c, `Create ${plan.fields.title}`)
    assert.equal(listProposals(c).length, 0)
  }
})

test('provider usage is persisted before a subsequent stream read fails', async () => {
  const c = convo(); let pulls = 0
  const h = harness([() => new Response(new ReadableStream({ pull(controller) {
    if (pulls++ === 0) controller.enqueue(new TextEncoder().encode(packet({ choices: [], usage: { prompt_tokens: 42, completion_tokens: 17 } })))
    else controller.error(new Error('Synthetic reset after usage'))
  } }))])
  await finished(h, c, 'Create a task')
  assert.equal(listProposals(c).length, 0)
  const rows = usageRows(c); assert.equal(rows.length, 1)
  assert.equal(rows[0].prompt_tokens, 42); assert.equal(rows[0].completion_tokens, 17)
  assert.equal(rows[0].cost_usd, 0.000076)
})

test('cancel preserves known usage and emits one terminal even if the provider finishes late', async () => {
  const c = convo(); let stream!: ReadableStreamDefaultController<Uint8Array>
  const plan = create('clarify')
  const h = harness([() => new Response(new ReadableStream({ start(controller) { stream = controller } }))])
  const { requestId } = h.service.sendMessage(c, `Maybe create ${plan.fields.title}?`)
  await tick()
  stream.enqueue(new TextEncoder().encode(packet({ choices: [], usage: { prompt_tokens: 42, completion_tokens: 17 } })))
  await tick()
  h.service.cancelRequest(c)
  assert.equal(terminals(h, requestId).length, 1)
  assert.equal((terminals(h, requestId)[0] as Extract<ChatStreamEvent, {type:'error'}>).reason, 'cancelled')
  stream.enqueue(new TextEncoder().encode(packet({ choices: [{ delta: tool('interpret_task_request', plan), finish_reason: 'tool_calls' }] }) + 'data: [DONE]\n\n')); stream.close()
  await tick(); await tick()
  assert.equal(terminals(h, requestId).length, 1)
  assert.equal(loadDialogue(c).clarification, undefined); assert.equal(listProposals(c).length, 0)
  assert.equal(usageRows(c)[0].completion_tokens, 17)
  await finished(h, c, 'I confirm')
  assert.equal(listProposals(c).length, 0)
})

test('idle cancellation consumes recorded clarification and preserves other conversations', async () => {
  const a = convo(), b = convo(), pa = create('clarify'), pb = create('clarify')
  const h = harness([() => response(pa), () => response(pb)])
  await finished(h, a, `Maybe create ${pa.fields.title}?`); await finished(h, b, `Maybe create ${pb.fields.title}?`)
  h.service.cancelRequest(a)
  assert.equal(loadDialogue(a).clarification, undefined); assert.ok(loadDialogue(b).clarification)
  await finished(h, a, 'I confirm'); await finished(h, b, 'I confirm')
  assert.equal(listProposals(a).length, 0); assert.equal(listProposals(b).length, 1)
})

test('cancelling one active conversation leaves another request running', async () => {
  const a = convo(), b = convo(), pa = create('clarify'), pb = create('clarify')
  let finishA!: (r: Response) => void, finishB!: (r: Response) => void
  const h = harness([
    () => new Promise(resolve => { finishA = resolve }),
    () => new Promise(resolve => { finishB = resolve })
  ])
  const ra = h.service.sendMessage(a, `Maybe create ${pa.fields.title}?`).requestId
  const rb = h.service.sendMessage(b, `Maybe create ${pb.fields.title}?`).requestId
  h.service.cancelRequest(a)
  assert.equal(terminals(h, ra).length, 1); assert.equal(terminals(h, rb).length, 0)
  finishA(response(pa)); finishB(response(pb)); await tick(); await tick()
  assert.equal(loadDialogue(a).clarification, undefined); assert.ok(loadDialogue(b).clarification)
  assert.equal(terminals(h, ra).length, 1); assert.equal(terminals(h, rb).length, 1)
})

test('cancellation at clarification completion clears newly persisted state', async () => {
  const c = convo(), plan = create('clarify'), h = harness([() => response(plan)])
  h.service.setChatEventListener(e => { h.events.push(e); if (e.type === 'done') h.service.cancelRequest(c) })
  await finished(h, c, `Maybe create ${plan.fields.title}?`)
  assert.equal(loadDialogue(c).clarification, undefined)
  await finished(h, c, 'I confirm'); assert.equal(listProposals(c).length, 0)
})

test('timeout sends exactly one terminal and the renderer exits loading; late completion is ignored', async () => {
  const c = convo(); let resolveFetch!: (r: Response) => void
  const plan = create('clarify'), h = harness([() => new Promise(resolve => { resolveFetch = resolve })], 5)
  const gate = new ChatEventGate(); let loading = false
  let finish!: () => void
  const completed = new Promise<void>(resolve => { finish = resolve })
  h.service.setChatEventListener(e => {
    h.events.push(e)
    if (gate.accept(e)) {
      if (e.type === 'started') loading = true
      if (e.type === 'done' || e.type === 'error') { loading = false; finish() }
    }
  })
  const { requestId } = h.service.sendMessage(c, `Maybe create ${plan.fields.title}?`)
  assert.equal(loading, true); await completed
  assert.equal(loading, false)
  assert.equal((terminals(h, requestId)[0] as Extract<ChatStreamEvent, {type:'error'}>).reason, 'timeout')
  resolveFetch(response(plan)); await tick(); await tick()
  assert.equal(terminals(h, requestId).length, 1); assert.equal(listProposals(c).length, 0)
  assert.equal(loadDialogue(c).clarification, undefined)
  assert.equal(gate.accept({ requestId, conversationId: c, type: 'delta', text: 'late' }), false)
})

test('superseded and deleted conversations cannot receive late proposals or messages', async () => {
  const c = convo(); let resolveOld!: (r: Response) => void
  const oldPlan = create(), newPlan = create()
  const h = harness([() => new Promise(resolve => { resolveOld = resolve }), () => response(newPlan)])
  const old = h.service.sendMessage(c, `Create ${oldPlan.fields.title}`).requestId
  const current = await finished(h, c, `Create ${newPlan.fields.title}`)
  assert.equal((terminals(h, old)[0] as Extract<ChatStreamEvent, {type:'error'}>).reason, 'superseded')
  h.service.cancelRequest(c); convos.deleteConversation(c)
  resolveOld(response(oldPlan)); await tick(); await tick()
  assert.equal(convos.getConversation(c), undefined)
  assert.equal(getDb().prepare('SELECT COUNT(*) AS n FROM approvals WHERE conversation_id = ?').get(c)!.n, 0)
  assert.equal(terminals(h, old).length, 1); assert.equal(terminals(h, current).length, 1)
  const gate = new ChatEventGate()
  gate.accept({ requestId: old, conversationId: c, type: 'started' })
  gate.accept({ requestId: current, conversationId: c, type: 'started' })
  assert.equal(gate.accept(terminals(h, old)[0]), false)
})

test('provider retry uses a new call key; repeated metadata uses the existing key', async () => {
  const c = convo(), plan = create()
  const h = harness([() => { throw new Error('Synthetic network failure') }, () => response(plan)])
  await finished(h, c, `Create ${plan.fields.title}`); await finished(h, c, `Create ${plan.fields.title}`)
  const rows = usageRows(c)
  assert.equal(rows.length, 2); assert.notEqual(rows[0].request_key, rows[1].request_key)
  assert.equal(rows[0].prompt_tokens_known, 0); assert.equal(rows[1].prompt_tokens_known, 1)
  const call = beginProviderUsage(c, 'mock', config)
  call.onUsage({ promptTokens: 100, completionTokens: null })
  call.onUsage({ promptTokens: 100, completionTokens: 20 })
  call.onUsage({ promptTokens: 100, completionTokens: 20 })
  call.onUsage({ promptTokens: null, completionTokens: null })
  assert.equal(usageRows(c).length, 3)
  assert.equal(usageRows(c)[2].completion_tokens, 20)
})

test('connection tests record known, zero, missing and failed usage distinctly', async () => {
  const before = queryUsageRecords().length
  for (const usage of [{ prompt_tokens: 12, completion_tokens: 1 }, { prompt_tokens: 0, completion_tokens: 0 }, {}]) {
    const call = beginProviderUsage(null, 'mock-connection', config)
    const result = await testConnection({ apiKey: 'synthetic', model: 'mock-connection', onUsage: call.onUsage,
      fetchImpl: async () => Response.json({ usage }) })
    assert.equal(result.ok, true)
  }
  const call = beginProviderUsage(null, 'mock-connection', config)
  await testConnection({ apiKey: 'synthetic', model: 'mock-connection', onUsage: call.onUsage,
    fetchImpl: async () => { throw new Error('Synthetic failure') } })
  const records = queryUsageRecords().slice(before)
  assert.equal(records.length, 4)
  assert.deepEqual(records.map(r => r.promptTokens), [12, 0, null, null])
  const totals = summarizeUsage(records, new Date()).monthToDate
  assert.equal(totals.requests, 4); assert.equal(totals.unknownUsageRequests, 2)
  assert.equal(totals.totalTokens, 13); assert.equal(totals.costUsd, 0.000014)
  assert.equal(budgetStatus(totals.costUsd, 0.000014).overBudget, true)
})

test('renderer mounted mid-request accepts its terminal outcome and rejects later events', () => {
  const gate = new ChatEventGate(), conversationId = 1, requestId = 'already-running'
  assert.equal(gate.accept({ conversationId, requestId, type: 'delta', text: 'partial' }), true)
  assert.equal(gate.accept({ conversationId, requestId, type: 'error', reason: 'timeout', message: 'Timed out' }), true)
  assert.equal(gate.accept({ conversationId, requestId, type: 'delta', text: 'late' }), false)
})
