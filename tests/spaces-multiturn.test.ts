import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { setupDb } from './helpers'
import { getDb, initDatabase } from '../src/main/db'
import * as tasks from '../src/main/db/tasks'
import * as courses from '../src/main/db/courses'
import * as convos from '../src/main/assistant/conversations'
import { loadDialogue, invalidateClarification, CONTEXT_TTL_MS } from '../src/main/assistant/actionDialogue'
import { runConversationTurn } from '../src/main/assistant/chatFlow'
import { approveProposal, rejectProposal, editProposal, listProposals, clearProposalsForConversation } from '../src/main/assistant/approvals'
import type { ChatStreamEvent } from '../src/shared/types'

let ctx: ReturnType<typeof setupDb>
beforeEach(() => { ctx = setupDb() })
afterEach(() => { getDb().close(); ctx.cleanup() })
async function turn(conversationId: number, text: string, plan?: unknown) {
  const events: ChatStreamEvent[] = []
  let modelCalls = 0
  await runConversationTurn({ conversationId, text, requestId: 'test', isCurrent: () => true, emit: e => events.push(e),
    callModel: async request => {
      modelCalls++
      assert.ok(plan, `Follow-up must resolve stored candidates without the model: ${text}`)
      if (request.phase === 'reply') return { content: 'Read-only answer.', toolCalls: [] }
      return { content: '', toolCalls: [{ id: 'interpret', type: 'function', function: { name: 'interpret_task_request', arguments: JSON.stringify(plan) } }] }
    } })
  return { events, modelCalls, reply: convos.getMessages(conversationId).at(-1)!.content,
    proposals: events.filter((e): e is Extract<ChatStreamEvent, { type: 'proposal' }> => e.type === 'proposal').map(e => e.proposal) }
}
async function fixture(single = false) {
  const conversationId = convos.createConversation().id
  const space = courses.createCourse({ name: 'Fitness' })
  const first = tasks.createTask({ title: 'gym', category: 'personal' })
  getDb().prepare('UPDATE tasks SET id = 12, created_at = ? WHERE id = ?').run('2030-01-02T00:00:00.000Z', first.id)
  if (!single) {
    const second = tasks.createTask({ title: 'Gym', category: 'personal' })
    getDb().prepare('UPDATE tasks SET id = 8, created_at = ? WHERE id = ?').run('2030-01-01T00:00:00.000Z', second.id)
  }
  const result = await turn(conversationId, 'Donny can u add gym tasks to the fitness space', {
    kind: single ? 'clarify' : 'action', language: 'en', actionType: 'update_task',
    target: { kind: 'name', value: 'gym' }, spaceName: 'fitness', fields: {}
  })
  assert.equal(result.proposals.length, 0)
  assert.deepEqual(loadDialogue(conversationId).clarification!.taskIds, single ? [12] : [12, 8])
  return { conversationId, space, result }
}
function assertUnmoved() {
  for (const id of [12, 8]) if (tasks.getTask(id)) assert.equal(tasks.getTask(id)!.courseId, null)
}

test('exact live conversation: gym candidates #12/#8, both, both; one pending card, then approved continuation', async () => {
  const { conversationId: c, space, result } = await fixture()
  assert.match(result.reply, /#12: gym/)
  assert.match(result.reply, /#8: Gym/)
  const first = await turn(c, 'both')
  assert.equal(first.modelCalls, 0)
  assert.equal(first.proposals.length, 1)
  assert.equal(first.proposals[0].taskId, 12)
  assert.deepEqual(first.proposals[0].fields, { courseId: space.id })
  assert.match(first.reply, /next.*#8/)
  assert.deepEqual(loadDialogue(c).spaceQueue!.remainingIds, [8])
  assertUnmoved()
  const repeated = await turn(c, 'both')
  assert.equal(repeated.proposals.length, 0)
  assert.match(repeated.reply, /existing Approval Card for #12/)
  assert.doesNotMatch(repeated.reply, /Space name must be present/)
  assert.equal(listProposals(c).length, 1)
  assertUnmoved()
  assert.equal(approveProposal(first.proposals[0].id).ok, true)
  assert.equal(tasks.getTask(12)!.courseId, space.id)
  assert.equal(tasks.getTask(8)!.courseId, null)
  const next = await turn(c, 'next')
  assert.equal(next.proposals.length, 1)
  assert.equal(next.proposals[0].taskId, 8)
  assert.deepEqual(next.proposals[0].fields, { courseId: space.id })
  assert.equal(tasks.getTask(8)!.courseId, null)
  assert.equal(approveProposal(next.proposals[0].id).ok, true)
  assert.equal(approveProposal(next.proposals[0].id).ok, false)
  assert.equal(tasks.getTask(8)!.courseId, space.id)
  assert.equal((await turn(c, 'both')).proposals.length, 0)
  assert.equal(listProposals(c).length, 2)
})

for (const [text, taskId] of [['12', 12], ['#8', 8], ['the first one', 12], ['the second one', 8]] as const) {
  test(`follow-up ${text} selects exact recorded task #${taskId} and destination without a fresh search`, async () => {
    const { conversationId: c, space } = await fixture()
    // New matches must never alter previously presented options or ordinals.
    tasks.createTask({ title: 'gym' })
    getDb().close(); initDatabase(ctx.dir)
    const result = await turn(c, text)
    assert.equal(result.modelCalls, 0)
    assert.equal(result.proposals[0].taskId, taskId)
    assert.deepEqual(result.proposals[0].fields, { courseId: space.id })
    assertUnmoved()
  })
}

test('ambiguous references and out-of-list IDs repeat frozen options without losing fields or extending expiry', async () => {
  const { conversationId: c, space } = await fixture()
  const original = loadDialogue(c).clarification!
  tasks.createTask({ title: 'gym newly added' })
  for (const text of ['that one', '#999', 'the first or second one', 'yes']) {
    const result = await turn(c, text)
    assert.equal(result.proposals.length, 0)
    assert.match(result.reply, /Which task/)
    const stored = loadDialogue(c).clarification!
    assert.deepEqual(stored.taskIds, [12, 8])
    assert.equal(stored.fields.courseId, space.id)
    assert.equal(stored.expiresAt, original.expiresAt)
  }
  assert.equal((await turn(c, '#8')).proposals[0].taskId, 8)
})

test('single-task clarification reuses recorded Space and secure single-task update', async () => {
  const { conversationId: c, space } = await fixture(true)
  const result = await turn(c, '12')
  assert.equal(result.proposals.length, 1)
  assert.equal(result.proposals[0].taskId, 12)
  assert.deepEqual(result.proposals[0].fields, { courseId: space.id })
  assertUnmoved()
})

test('generic task clarification also accepts stable bare IDs without changing its existing schedule scope', async () => {
  const { conversationId: c } = await fixture()
  await turn(c, 'Change gym tasks to May 5 2030', { kind: 'action', language: 'en', actionType: 'update_task',
    target: { kind: 'name', value: 'gym' }, fields: { dueDate: '2030-05-05' } })
  const result = await turn(c, '12')
  assert.deepEqual(result.proposals[0].fields, { dueDate: '2030-05-05' })
  assert.equal(result.proposals[0].taskId, 12)
  assertUnmoved()
})

test('both with more than two candidates asks for one precise selection and preserves context', async () => {
  const { conversationId: c } = await fixture()
  tasks.createTask({ title: 'gym third' })
  await turn(c, 'Move gym tasks to Fitness', { kind: 'action', language: 'en', actionType: 'update_task', target: { kind: 'name', value: 'gym' }, spaceName: 'Fitness', fields: {} })
  assert.equal((await turn(c, 'both')).proposals.length, 0)
  assert.equal(loadDialogue(c).clarification!.taskIds.length, 3)
  assertUnmoved()
})

test('unrelated follow-up clears action scope; later both cannot resurrect prior user instructions', async () => {
  const { conversationId: c } = await fixture()
  await turn(c, 'Explain photosynthesis', { kind: 'information', language: 'en' })
  assert.equal(loadDialogue(c).clarification, undefined)
  const result = await turn(c, 'both')
  assert.equal(result.proposals.length, 0)
  assert.match(result.reply, /no active task selection/)
  assertUnmoved()
})

test('conversation switching never shares selections; returning to the original conversation uses its own options', async () => {
  const { conversationId: c } = await fixture()
  const other = convos.createConversation().id
  assert.equal((await turn(other, 'both')).proposals.length, 0)
  assert.equal((await turn(c, 'both')).proposals[0].taskId, 12)
  assertUnmoved()
})

for (const queued of [false, true]) {
  test(`cancellation clears ${queued ? 'queued' : 'unresolved'} scope and never executes a task`, async () => {
    const { conversationId: c } = await fixture()
    if (queued) await turn(c, 'both')
    const result = await turn(c, 'cancel')
    assert.match(result.reply, /Cancelled/)
    assert.equal(loadDialogue(c).clarification, undefined)
    assert.equal(loadDialogue(c).spaceQueue, undefined)
    assert.equal((await turn(c, 'both')).proposals.length, 0)
    if (queued) assert.equal(approveProposal(listProposals(c)[0].id).ok, false)
    assertUnmoved()
  })
}

test('existing IPC cancellation invalidates the pending queue; no follow-up can resume it', async () => {
  const { conversationId: c } = await fixture()
  const first = (await turn(c, 'both')).proposals[0]
  invalidateClarification(c)
  approveProposal(first.id)
  assert.equal((await turn(c, 'next')).proposals.length, 0)
  assert.equal(tasks.getTask(8)!.courseId, null)
})

for (const queued of [false, true]) {
  test(`expired ${queued ? 'queue' : 'clarification'} cannot be revived by both or next`, async () => {
    const { conversationId: c } = await fixture()
    if (queued) await turn(c, 'both')
    const state = loadDialogue(c)
    const scope = queued ? state.spaceQueue! : state.clarification!
    scope.expiresAt = new Date(Date.now() - CONTEXT_TTL_MS).toISOString()
    getDb().prepare('UPDATE assistant_action_context SET state = ? WHERE conversation_id = ?').run(JSON.stringify(state), c)
    assert.equal((await turn(c, queued ? 'next' : 'both')).proposals.length, 0)
    assertUnmoved()
  })
}

for (const change of ['deleted-first', 'deleted-selected', 'changed-selected'] as const) {
  test(`stored options remain stable when ${change}`, async () => {
    const { conversationId: c } = await fixture()
    if (change === 'deleted-first') tasks.deleteTask(12)
    if (change === 'deleted-selected') tasks.deleteTask(8)
    if (change === 'changed-selected') tasks.updateTask(8, { notes: 'Changed after clarification' })
    const result = await turn(c, 'the second one')
    if (change === 'deleted-first') assert.equal(result.proposals[0].taskId, 8)
    else {
      assert.equal(result.proposals.length, 0)
      assert.match(result.reply, /no longer available|changed since/)
    }
    assertUnmoved()
  })
}

for (const change of ['changed', 'deleted', 'imported'] as const) {
  test(`remaining task ${change} after first approval cannot use stale continuation scope`, async () => {
    const { conversationId: c } = await fixture()
    approveProposal((await turn(c, 'both')).proposals[0].id)
    if (change === 'changed') tasks.updateTask(8, { title: 'Changed after selection' })
    if (change === 'deleted') tasks.deleteTask(8)
    if (change === 'imported') getDb().prepare("UPDATE tasks SET external_source = 'brightspace' WHERE id = 8").run()
    const result = await turn(c, 'next')
    assert.equal(result.proposals.length, 0)
    assert.equal(listProposals(c).length, 1)
    if (tasks.getTask(8)) assert.equal(tasks.getTask(8)!.courseId, null)
  })
}

test('both cannot prepare even the first card when one selected task is imported', async () => {
  const { conversationId: c } = await fixture()
  getDb().prepare("UPDATE tasks SET external_source = 'brightspace' WHERE id = 8").run()
  const result = await turn(c, 'both')
  assert.equal(result.proposals.length, 0)
  assert.match(result.reply, /Brightspace/)
  assertUnmoved()
})

test('rejected first card stops continuation and a modified destination cannot propagate to remaining tasks', async () => {
  const { conversationId: c } = await fixture()
  const first = (await turn(c, 'both')).proposals[0]
  rejectProposal(first.id)
  assert.equal((await turn(c, 'next')).proposals.length, 0)
  assert.equal(loadDialogue(c).spaceQueue, undefined)
  await turn(c, 'Move gym tasks to Fitness', { kind: 'action', language: 'en', actionType: 'update_task', target: { kind: 'name', value: 'gym' }, spaceName: 'Fitness', fields: {} })
  const next = (await turn(c, 'both')).proposals[0]
  const other = courses.createCourse({ name: 'Different destination' })
  editProposal(next.id, { courseId: other.id })
  approveProposal(next.id)
  assert.equal((await turn(c, 'next')).proposals.length, 0)
  assert.equal(tasks.getTask(8)!.courseId, null)
})

test('cleared and deleted conversations cannot resume selections or execute orphan cards', async () => {
  const { conversationId: c } = await fixture()
  const first = (await turn(c, 'both')).proposals[0]
  convos.clearConversation(c)
  clearProposalsForConversation(c)
  assert.equal((await turn(c, 'both')).proposals.length, 0)
  assert.throws(() => approveProposal(first.id), /not found/)
  convos.deleteConversation(c)
  await assert.rejects(() => turn(c, 'both'), /Conversation not found/)
  assertUnmoved()
})

test('approval-status question retains the explicitly selected remaining task without issuing a card', async () => {
  const { conversationId: c } = await fixture()
  const first = (await turn(c, 'both')).proposals[0]
  approveProposal(first.id)
  const result = await turn(c, 'Is it applied?', { kind: 'approval_status', language: 'en' })
  assert.equal(result.proposals.length, 0)
  assert.match(result.reply, /Approved and applied/)
  assert.deepEqual(loadDialogue(c).spaceQueue!.remainingIds, [8])
  assert.equal((await turn(c, 'next')).proposals[0].taskId, 8)
  assert.equal(tasks.getTask(8)!.courseId, null)
})

test('pending card cannot be bypassed by next, another ID, or an ordinal', async () => {
  const { conversationId: c } = await fixture()
  await turn(c, 'both')
  for (const text of ['next', '#8', 'the second one']) {
    const result = await turn(c, text)
    assert.equal(result.proposals.length, 0)
    assert.match(result.reply, /existing Approval Card/)
    assert.equal(listProposals(c).length, 1)
    assertUnmoved()
  }
})

test('deleted destination and expired first proposal stop continuation', async () => {
  const { conversationId: c, space } = await fixture()
  const first = (await turn(c, 'both')).proposals[0]
  getDb().prepare('UPDATE approvals SET expires_at = ? WHERE id = ?').run('2000-01-01T00:00:00.000Z', first.id)
  assert.equal((await turn(c, 'next')).proposals.length, 0)
  assert.equal(loadDialogue(c).spaceQueue, undefined)
  // A new explicit request can start a fresh selection; deleting its destination then prevents writes.
  await turn(c, 'Move gym tasks to Fitness', { kind: 'action', language: 'en', actionType: 'update_task', target: { kind: 'name', value: 'gym' }, spaceName: 'Fitness', fields: {} })
  courses.deleteCourse(space.id)
  assert.equal((await turn(c, 'both')).proposals.length, 0)
  assertUnmoved()
})
