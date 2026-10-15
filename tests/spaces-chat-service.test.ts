import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { setupDb } from './helpers'
import { getDb } from '../src/main/db'
import * as tasks from '../src/main/db/tasks'
import * as courses from '../src/main/db/courses'
import * as conversations from '../src/main/assistant/conversations'
import { createChatService } from '../src/main/assistant/chatService'
import { loadDialogue } from '../src/main/assistant/actionDialogue'
import { approveProposal, listProposals } from '../src/main/assistant/approvals'
import type { ChatStreamEvent } from '../src/shared/types'

// Full native chat entry point and provider SSE parser, with only HTTP mocked.
// Follow-ups MUST bypass HTTP entirely; provider output is never approval authority.
let ctx: ReturnType<typeof setupDb>
beforeEach(() => { ctx = setupDb() })
afterEach(() => { getDb().close(); ctx.cleanup() })
const packet = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`
function interpreted(plan: unknown): Response {
  const args = JSON.stringify(plan), split = Math.floor(args.length / 2)
  return new Response(packet({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'route', type: 'function',
    function: { name: 'interpret_task_request', arguments: args.slice(0, split) } }] }, finish_reason: null }] }) +
    packet({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: args.slice(split) } }] }, finish_reason: 'tool_calls' }],
      usage: { prompt_tokens: 10, completion_tokens: 5 } }) + 'data: [DONE]\n\n')
}
function harness(replies: Response[]) {
  const events: ChatStreamEvent[] = [], bodies: Record<string, unknown>[] = [], errors: unknown[] = []
  const service = createChatService({ timeoutMs: 2000,
    prepareConfig: () => ({ apiKey: 'synthetic', model: 'mock', maxOutputTokens: 500, priceInPerMTok: 1, priceOutPerMTok: 2 }),
    fetchImpl: async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)))
      try { assert.ok(replies.length, 'deterministic selection unexpectedly called the model'); return replies.shift()! }
      catch (error) { errors.push(error); throw error }
    }
  })
  service.setChatEventListener(event => events.push(event))
  return { bodies, service, async send(conversationId: number, text: string) {
    const { requestId } = service.sendMessage(conversationId, text)
    for (let i = 0; i < 200; i++) {
      if (events.some(e => e.requestId === requestId && (e.type === 'done' || e.type === 'error'))) break
      await new Promise<void>(resolve => setImmediate(resolve))
    }
    assert.deepEqual(errors, [])
    const turnEvents = events.filter(e => e.requestId === requestId)
    const terminals = turnEvents.filter(e => e.type === 'done' || e.type === 'error')
    assert.equal(terminals.length, 1)
    assert.equal(terminals[0].type, 'done', JSON.stringify(terminals[0]))
    return { text: (terminals[0] as Extract<ChatStreamEvent, { type: 'done' }>).content, events: turnEvents,
      proposals: turnEvents.filter((e): e is Extract<ChatStreamEvent, { type: 'proposal' }> => e.type === 'proposal').map(e => e.proposal) }
  } }
}
function fixture() {
  const c = conversations.createConversation().id
  const space = courses.createCourse({ name: 'Fitness', color: '#3b82f6' })
  const first = tasks.createTask({ title: 'gym', category: 'personal', dueDate: '2030-01-02' })
  getDb().prepare('UPDATE tasks SET id = 12 WHERE id = ?').run(first.id)
  const second = tasks.createTask({ title: 'Gym', category: 'personal', dueDate: '2030-01-03' })
  getDb().prepare('UPDATE tasks SET id = 8 WHERE id = ?').run(second.id)
  tasks.setTaskCompleted(8, true) // Matches the live report: #12 open, #8 completed.
  return { c, space }
}
const movePlan = { kind: 'action', language: 'en', actionType: 'update_task',
  target: { kind: 'name', value: 'gym' }, spaceName: 'Fitness', fields: {} }

for (const selection of ['both', 'both of them']) {
  test(`native chat service: original request → clarification → ${selection} → card → approval → next → separate card`, async () => {
    const { c, space } = fixture()
    const h = harness([interpreted(movePlan)])
    const initial = await h.send(c, 'Move my gym tasks to the Fitness Space.')
    assert.equal(initial.proposals.length, 0)
    assert.match(initial.text, /1\. #12: gym\n2\. #8: Gym/)
    assert.deepEqual(loadDialogue(c).clarification!.taskIds, [12, 8])
    assert.equal(loadDialogue(c).clarification!.fields.courseId, space.id)
    assert.equal(h.bodies.length, 1)
    const first = await h.send(c, selection)
    assert.deepEqual(first.events.map(e => e.type), ['started', 'proposal', 'done'])
    assert.equal(first.proposals.length, 1)
    assert.equal(first.proposals[0].actionType, 'update_task')
    assert.equal(first.proposals[0].taskId, 12)
    assert.deepEqual(first.proposals[0].fields, { courseId: space.id })
    assert.equal(h.bodies.length, 1, 'neither interpretation nor reply provider can intercept selection')
    assert.equal(tasks.getTask(12)!.courseId, null)
    assert.equal(tasks.getTask(8)!.courseId, null)
    const repeat = await h.send(c, 'both of them')
    assert.equal(repeat.proposals.length, 0)
    assert.match(repeat.text, /existing Approval Card/)
    assert.equal(listProposals(c).length, 1)
    assert.equal(approveProposal(first.proposals[0].id).ok, true)
    assert.equal(tasks.getTask(12)!.courseId, space.id)
    assert.equal(tasks.getTask(8)!.courseId, null)
    const next = await h.send(c, 'next')
    assert.deepEqual(next.events.map(e => e.type), ['started', 'proposal', 'done'])
    assert.equal(next.proposals.length, 1)
    assert.equal(next.proposals[0].taskId, 8)
    assert.notEqual(next.proposals[0].id, first.proposals[0].id)
    assert.deepEqual(next.proposals[0].fields, { courseId: space.id })
    assert.equal(tasks.getTask(8)!.courseId, null, 'second update still needs independent approval')
    assert.equal(approveProposal(next.proposals[0].id).ok, true)
    assert.equal(approveProposal(next.proposals[0].id).ok, false)
    assert.equal(tasks.getTask(8)!.completed, true, 'moving a completed task preserves its status')
    assert.equal(tasks.getTask(8)!.courseId, space.id)
    assert.equal(h.bodies.length, 1, 'the entire selection/approval sequence makes no further provider calls')
    assert.equal(getDb().prepare('SELECT COUNT(*) AS n FROM ai_usage WHERE conversation_id = ?').get(c)!.n, 1)
  })
}

test('a model-authored clarification without server-recorded scope cannot bypass deterministic follow-ups', async () => {
  const { c } = fixture()
  const h = harness([interpreted({ kind: 'information', language: 'en' }),
    new Response(packet({ choices: [{ delta: { content: 'Which task? #12 or #8?' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 5 } }) + 'data: [DONE]\n\n')])
  await h.send(c, 'Move my gym tasks to the Fitness Space.')
  assert.equal(loadDialogue(c).clarification, undefined)
  const result = await h.send(c, 'both')
  assert.match(result.text, /no active task selection/)
  assert.equal(result.proposals.length, 0)
  assert.equal(h.bodies.length, 2, 'both is intercepted even without valid context; old user history cannot grant scope')
  assert.equal(listProposals(c).length, 0)
})
