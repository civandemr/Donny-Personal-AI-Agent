import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setupDb } from './helpers'
import { getDb } from '../src/main/db'
import * as convos from '../src/main/assistant/conversations'
import { createChatService } from '../src/main/assistant/chatService'
import { listProposals } from '../src/main/assistant/approvals'
import { beginProviderUsage } from '../src/main/assistant/providerUsage'
import { queryUsageRecords } from '../src/main/assistant/usageStore'
import { summarizeUsage } from '../src/main/assistant/usageStats'
import { BudgetExceededError, budgetExceededMessage, budgetStatus } from '../src/main/assistant/budget'
import { runConnectionTest } from '../src/main/assistant/connectionTest'
import type { ChatStreamEvent } from '../src/shared/types'

let ctx: ReturnType<typeof setupDb>
beforeEach(() => { ctx = setupDb() })
afterEach(() => { getDb().close(); ctx.cleanup() })

const config = { apiKey: 'synthetic-key', model: 'mock', maxOutputTokens: 500, priceInPerMTok: 1, priceOutPerMTok: 2 }
const convo = () => convos.createConversation().id
const tick = () => new Promise<void>(resolve => setImmediate(resolve))
const packet = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`
const tool = (name: string, args: unknown) => ({ tool_calls: [{ index: 0, id: randomUUID(), type: 'function', function: { name, arguments: JSON.stringify(args) } }] })
const withUsage = (usage: unknown): Record<string, unknown> => (usage == null ? {} : { usage })

const interpret = (plan: unknown = { kind: 'none', language: 'en' }, usage: unknown = { prompt_tokens: 10, completion_tokens: 5 }) =>
  new Response(packet({ choices: [{ delta: tool('interpret_task_request', plan), finish_reason: 'tool_calls' }], ...withUsage(usage) }) + 'data: [DONE]\n\n')
const toolCall = (name: string, usage: unknown = { prompt_tokens: 20, completion_tokens: 7 }) =>
  new Response(packet({ choices: [{ delta: tool(name, {}), finish_reason: 'tool_calls' }], ...withUsage(usage) }) + 'data: [DONE]\n\n')
const answer = (content: string, usage: unknown = { prompt_tokens: 30, completion_tokens: 9 }) =>
  new Response(packet({ choices: [{ delta: { content }, finish_reason: 'stop' }], ...withUsage(usage) }) + 'data: [DONE]\n\n')

type Harness = ReturnType<typeof harness>
function harness(replies: Array<() => Response | Promise<Response>>, assertBudget: () => void, timeoutMs = 1000) {
  const events: ChatStreamEvent[] = [], bodies: Record<string, unknown>[] = []
  const service = createChatService({ prepareConfig: () => config, assertBudget, timeoutMs,
    fetchImpl: async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)))
      assert.ok(replies.length, 'unexpected provider call')
      return replies.shift()!()
    }
  })
  service.setChatEventListener(e => events.push(e))
  return { service, events, bodies }
}
const terminals = (h: Harness, id: string) => h.events.filter(e => e.requestId === id && (e.type === 'done' || e.type === 'error'))
const errorOf = (h: Harness, id: string) => terminals(h, id)[0] as Extract<ChatStreamEvent, { type: 'error' }>
async function finished(h: Harness, c: number, text: string) {
  const { requestId } = h.service.sendMessage(c, text)
  for (let i = 0; i < 200 && terminals(h, requestId).length === 0; i++) await tick()
  assert.equal(terminals(h, requestId).length, 1)
  return requestId
}

/** A realistic guard: refuses when estimated month-to-date cost reaches the budget. */
function usageBudgetGuard(budgetUsd: number) {
  let checks = 0
  return {
    get checks() { return checks },
    assertBudget: (): void => {
      checks++
      const cost = summarizeUsage(queryUsageRecords(), new Date()).monthToDate.costUsd
      const status = budgetStatus(cost, budgetUsd)
      if (status.overBudget) throw new BudgetExceededError(budgetExceededMessage(status.budgetUsd))
    }
  }
}

test('every billable model call in a turn is gated (guard runs once per call, not once per turn)', async () => {
  const c = convo()
  const guard = usageBudgetGuard(0) // 0 = unlimited, never blocks
  const h = harness([() => interpret(), () => toolCall('list_tasks'), () => answer('Synthetic answer')], guard.assertBudget)
  await finished(h, c, 'What tasks are due?')
  assert.equal(h.bodies.length, 3)
  assert.equal(guard.checks, 1 + h.bodies.length, 'one pre-turn check plus one check per provider call')
})

test('budget exhausted before a request: no provider call is made and the budget notice is shown', async () => {
  const c = convo()
  // Pre-existing usage already exceeds the budget.
  beginProviderUsage(null, 'mock', config).onUsage({ promptTokens: 100, completionTokens: 100 })
  const guard = usageBudgetGuard(0.00001)
  const h = harness([], guard.assertBudget)
  const id = await finished(h, c, 'Plan my day')
  assert.equal(h.bodies.length, 0, 'no provider call when already over budget')
  assert.equal(terminals(h, id).length, 1)
  assert.match(errorOf(h, id).message, /estimated monthly AI budget/i)
})

test('budget reached during a multi-call turn stops further model calls', async () => {
  const c = convo()
  // Interpret records 10 prompt + 5 completion = 0.00002 at these prices.
  const guard = usageBudgetGuard(0.00002)
  const h = harness([() => interpret(), () => answer('should never be requested')], guard.assertBudget)
  const id = await finished(h, c, 'What tasks are due?')
  assert.equal(h.bodies.length, 1, 'the reply call is never dispatched after the budget is reached')
  assert.equal(errorOf(h, id).type, 'error')
  assert.match(errorOf(h, id).message, /estimated monthly AI budget/i)
  assert.equal(listProposals(c).length, 0)
})

test('unlimited budget (0 or invalid) never blocks a full multi-call turn', async () => {
  for (const budget of [0, -1, NaN, Infinity]) {
    assert.equal(budgetStatus(1_000_000, budget).overBudget, false)
    const c = convo()
    const guard = usageBudgetGuard(budget)
    const h = harness([() => interpret(), () => toolCall('list_tasks'), () => answer('Done')], guard.assertBudget)
    const id = await finished(h, c, 'Review my tasks')
    assert.equal(h.bodies.length, 3)
    assert.equal(terminals(h, id)[0].type, 'done')
  }
})

test('connection test with an exhausted budget is refused without contacting the provider', async () => {
  let ran = false
  beginProviderUsage(null, 'mock', config).onUsage({ promptTokens: 100, completionTokens: 100 })
  const guard = usageBudgetGuard(0.00001)
  const result = await runConnectionTest({
    assertBudget: guard.assertBudget,
    test: async () => { ran = true; return { ok: true, message: 'Connection successful' } }
  })
  assert.equal(ran, false, 'the billable provider request must not run')
  assert.equal(result.ok, false)
  assert.match(result.message, /estimated monthly AI budget/i)
})

test('connection test within budget runs normally', async () => {
  let ran = false
  const result = await runConnectionTest({
    assertBudget: () => {},
    test: async () => { ran = true; return { ok: true, message: 'Connection successful' } }
  })
  assert.equal(ran, true)
  assert.deepEqual(result, { ok: true, message: 'Connection successful' })
})

test('missing provider usage is recorded as unknown and never invented as cost', async () => {
  const c = convo()
  const guard = usageBudgetGuard(0)
  const h = harness([() => interpret({ kind: 'none', language: 'en' }, null), () => answer('Answer', null)], guard.assertBudget)
  await finished(h, c, 'Hello')
  const records = queryUsageRecords()
  assert.equal(records.length, 2)
  assert.deepEqual(records.map(r => r.promptTokens), [null, null])
  assert.deepEqual(records.map(r => r.completionTokens), [null, null])
  assert.deepEqual(records.map(r => r.costUsd), [0, 0])
  const month = summarizeUsage(records, new Date()).monthToDate
  assert.equal(month.requests, 2)
  assert.equal(month.unknownUsageRequests, 2)
  assert.equal(month.costUsd, 0)
  // Unknown usage does not trip a budget: the estimated cost is genuinely zero.
  assert.equal(budgetStatus(month.costUsd, 0.00001).overBudget, false)
})

test('estimated usage accumulates across the model calls of one turn', async () => {
  const c = convo()
  const guard = usageBudgetGuard(0)
  const h = harness([() => interpret(), () => toolCall('list_tasks'), () => answer('Answer')], guard.assertBudget)
  await finished(h, c, 'Summarize my tasks')
  const records = queryUsageRecords()
  assert.equal(records.length, 3)
  const month = summarizeUsage(records, new Date()).monthToDate
  assert.equal(month.promptTokens, 60)
  assert.equal(month.completionTokens, 21)
  // (60 * 1 + 21 * 2) / 1e6
  assert.equal(month.costUsd, 0.000102)
})

test('budget notice copy is an estimate, not an exact billing cap', () => {
  assert.match(budgetExceededMessage(4.2), /estimated monthly AI budget of \$4\.20/)
  assert.match(budgetExceededMessage(0.01), /estimated monthly AI budget of \$0\.01/)
})
