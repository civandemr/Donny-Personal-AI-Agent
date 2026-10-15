import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { setupDb } from './helpers'
import { getDb } from '../src/main/db'
import * as tasks from '../src/main/db/tasks'
import * as courses from '../src/main/db/courses'
import * as convos from '../src/main/assistant/conversations'
import { runConversationTurn, type ModelRequest } from '../src/main/assistant/chatFlow'
import type { ModelTurn } from '../src/main/assistant/toolLoop'
import { loadDialogue, parseInterpretation } from '../src/main/assistant/actionDialogue'
import { approveProposal, rejectProposal, listProposals, validateFields } from '../src/main/assistant/approvals'
import { getAppAwareness, awarenessPrompt } from '../src/main/assistant/awareness'
import { SPACE_COPY } from '../src/shared/spaces'
import { executeTool } from '../src/main/assistant/tools'

let ctx: ReturnType<typeof setupDb>
beforeEach(() => { ctx = setupDb() })
afterEach(() => { getDb().close(); ctx.cleanup() })
function tool(name: string, args: unknown): ModelTurn {
  return { content: '', toolCalls: [{ id: name, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }
}
async function send(c: number, text: string, plan: unknown, reply?: (request: ModelRequest) => ModelTurn): Promise<string> {
  let content = ''
  await runConversationTurn({ conversationId: c, text, requestId: 'test', isCurrent: () => true,
    emit: e => { if (e.type === 'done') content = e.content },
    callModel: async request => {
      if (request.phase === 'interpret') return tool('interpret_task_request', plan)
      assert.ok(reply, 'unexpected reply model call')
      return reply(request)
    } })
  return content
}
const info = { kind: 'information', language: 'en' }
const status = { kind: 'approval_status', language: 'en' }
const assignment = (spaceName: string, taskName: string) => ({ kind: 'action', language: 'en', actionType: 'update_task', target: { kind: 'name', value: taskName }, spaceName, fields: {} })
async function createSpace(c: number, name = 'Fitness') {
  await send(c, `Create a Space called ${name}`, { kind: 'action', language: 'en', actionType: 'create_space', fields: { name } })
  return listProposals(c).at(-1)!
}
function grounding(request: ModelRequest): { status: string; summary: string }[] {
  const prompt = request.messages[0].content!
  const text = prompt.split('Authoritative stored proposal outcomes for this conversation (freshly read from the database):\n')[1].split('\n')[0]
  return JSON.parse(text)
}

test('approved Create Space stays grounded after stale pending conversation text and lost dialogue context', async () => {
  const c = convos.createConversation().id
  const p = await createSpace(c)
  assert.equal(approveProposal(p.id).ok, true)
  // Simulate older assistant wording and expired/lost focus: stored approvals still govern.
  convos.addMessage(c, 'assistant', 'Fitness is still pending. Approve the card.')
  getDb().prepare('DELETE FROM assistant_action_context WHERE conversation_id = ?').run(c)
  const result = await send(c, 'I approved Fitness. Is it still pending?', status)
  assert.match(result, /Fitness.*Approved and applied/)
  assert.doesNotMatch(result, /pending|awaiting approval|Approve the card/i)
  await send(c, 'Tell me about Fitness', info, request => {
    assert.equal(grounding(request)[0].status, 'approved')
    assert.match(request.messages[0].content!, /never describe it as pending/)
    return { content: 'Fitness was approved and applied.', toolCalls: [] }
  })
})

test('every model reply iteration reloads stored outcomes, scoped to the current conversation', async () => {
  const c = convos.createConversation().id
  const p = await createSpace(c)
  const other = convos.createConversation().id
  await createSpace(other, 'Other private Space')
  let rounds = 0
  await send(c, 'What Spaces do I have?', info, request => {
    rounds++
    const records = grounding(request)
    assert.equal(records.length, 1)
    assert.doesNotMatch(JSON.stringify(records), /Other private/)
    if (rounds === 1) {
      assert.equal(records[0].status, 'pending')
      assert.equal(approveProposal(p.id).ok, true)
      return tool('list_courses', {})
    }
    assert.equal(records[0].status, 'approved')
    assert.equal(request.messages.at(-1)!.role, 'tool')
    return { content: 'Fitness exists.', toolCalls: [] }
  })
  assert.equal(rounds, 2)
})

for (const outcome of ['pending', 'rejected', 'expired', 'failed'] as const) {
  test(`status question reads authoritative ${outcome} state without claiming execution`, async () => {
    const c = convos.createConversation().id
    const p = await createSpace(c)
    if (outcome === 'rejected') rejectProposal(p.id)
    if (outcome === 'expired') getDb().prepare('UPDATE approvals SET expires_at = ? WHERE id = ?').run('2000-01-01T00:00:00.000Z', p.id)
    if (outcome === 'failed') {
      getDb().prepare('UPDATE approvals SET fields = ? WHERE id = ?').run('{', p.id)
      assert.equal(approveProposal(p.id).ok, false)
    }
    const reply = await send(c, 'Did you create Fitness?', status)
    assert.match(reply, /not applied/i)
    assert.doesNotMatch(reply, /Approved and applied/)
    assert.equal(courses.listCourses().some(c => c.name === 'Fitness'), false)
  })
}

test('default-color facts derive from the validator default, editor default and capability registry', async () => {
  const manual = courses.createCourse({ name: 'Manual default' })
  assert.equal(manual.color, SPACE_COPY.defaultColor)
  assert.equal(validateFields('create_space', { name: 'Default' }).color, SPACE_COPY.defaultColor)
  const c = convos.createConversation().id
  const p = await createSpace(c)
  assert.equal(p.fields.color, manual.color)
  assert.equal(approveProposal(p.id).course!.color, manual.color)
  const facts = getAppAwareness()
  assert.equal(facts.spaceDefaults.color, SPACE_COPY.defaultColor)
  assert.match(facts.spaceDefaults.behavior, /omitted.*#818cf8/)
  assert.match(awarenessPrompt(), /#818cf8.*indigo/)
  assert.match(JSON.stringify(executeTool('get_capabilities', {})), /#818cf8/)
  await send(c, 'What happens when a Space color is omitted?', info, request => {
    assert.match(request.messages[0].content!, /When color is omitted.*#818cf8/)
    return { content: 'It uses indigo #818cf8.', toolCalls: [] }
  })
})

test('named task-to-Space request resolves to existing secure update approval and only changes association', async () => {
  const c = convos.createConversation().id
  const space = courses.createCourse({ name: 'Fitness' })
  const task = tasks.createTask({ title: 'Gym strength', category: 'personal', dueDate: '2030-01-01', notes: 'Keep me' })
  await send(c, 'Move Gym strength into Fitness', assignment('Fitness', 'Gym strength'))
  const p = listProposals(c)[0]
  assert.equal(p.actionType, 'update_task')
  assert.equal(p.taskId, task.id)
  assert.deepEqual(p.fields, { courseId: space.id })
  assert.equal(tasks.getTask(task.id)!.courseId, null)
  assert.equal(approveProposal(p.id).ok, true)
  assert.equal(tasks.getTask(task.id)!.courseId, space.id)
  assert.equal(tasks.getTask(task.id)!.category, 'personal')
  assert.equal(tasks.getTask(task.id)!.notes, 'Keep me')
  assert.equal(approveProposal(p.id).ok, false)
})

test('multiple gym matches including an exact name clarify; selection retains Space and prepares one card', async () => {
  const c = convos.createConversation().id
  const space = courses.createCourse({ name: 'Fitness' })
  tasks.createTask({ title: 'gym' }); tasks.createTask({ title: 'gym cardio' })
  const reply = await send(c, 'Add all my gym tasks to Fitness', assignment('Fitness', 'gym'))
  assert.match(reply, /Which task/)
  assert.match(reply, /one at a time/)
  assert.match(reply, /gym cardio/)
  assert.equal(listProposals(c).length, 0)
  assert.equal(loadDialogue(c).clarification!.fields.courseId, space.id)
  const displayed = loadDialogue(c).clarification!.taskIds
  await send(c, 'Move the second one', { kind: 'action', language: 'en', actionType: 'update_task', target: { kind: 'selection', value: 2, evidence: 'second' }, fields: {} })
  const proposals = listProposals(c)
  assert.equal(proposals.length, 1)
  assert.equal(proposals[0].taskId, displayed[1])
  assert.deepEqual(proposals[0].fields, { courseId: space.id })
  assert.equal(approveProposal(proposals[0].id).ok, true)
  assert.equal(tasks.getTask(displayed[0])!.courseId, null)
  assert.equal(tasks.getTask(displayed[1])!.courseId, space.id)
})

test('Space assignment rejection and stale-task guard preserve existing task data', async () => {
  const c = convos.createConversation().id
  courses.createCourse({ name: 'Fitness' })
  const task = tasks.createTask({ title: 'Gym test' })
  await send(c, 'Move Gym test to Fitness', assignment('Fitness', 'Gym test'))
  rejectProposal(listProposals(c)[0].id)
  assert.equal(tasks.getTask(task.id)!.courseId, null)
  await send(c, 'Move Gym test to Fitness', assignment('Fitness', 'Gym test'))
  const pending = listProposals(c).find(p => p.status === 'pending')!
  tasks.updateTask(task.id, { notes: 'Changed since proposal' })
  assert.equal(approveProposal(pending.id).ok, false)
  assert.equal(tasks.getTask(task.id)!.courseId, null)
})

test('imported task cannot be moved to a Space or proposed for mutation', async () => {
  const c = convos.createConversation().id
  courses.createCourse({ name: 'Fitness' })
  const imported = tasks.upsertExternal({ title: 'Gym imported', notes: '', dueDate: '2030-01-01', dueTime: null,
    courseId: null, externalSource: 'brightspace', externalId: 'gym', externalUrl: null, feedId: null, recurrenceId: null })
  const reply = await send(c, 'Move Gym imported to Fitness', assignment('Fitness', 'Gym imported'))
  assert.match(reply, /managed by Brightspace/)
  assert.equal(listProposals(c).length, 0)
  assert.equal(tasks.getTask(imported.id)!.courseId, null)
})

test('missing or ambiguous destination and invented/conflicting Space scopes cannot create an update card', async () => {
  const c = convos.createConversation().id
  tasks.createTask({ title: 'Gym' })
  const fitness = courses.createCourse({ name: 'Fitness', code: 'FIT' })
  courses.createCourse({ name: 'Another Fitness', code: 'FIT' })
  for (const [text, plan] of [
    ['Move Gym to Missing', assignment('Missing', 'Gym')],
    ['Move Gym to FIT', assignment('FIT', 'Gym')],
    ['Move Gym to Fitness', assignment('Invented', 'Gym')],
    ['Move Gym to Fitness', { ...assignment('Fitness', 'Gym'), fields: { courseId: fitness.id + 1 } }]
  ] as const) {
    await send(c, text, plan)
    assert.equal(listProposals(c).length, 0)
  }
  assert.throws(() => parseInterpretation({ ...info, spaceName: 'Fitness' }))
  assert.throws(() => parseInterpretation({ ...status, fields: { courseId: fitness.id } }))
})

test('capability prompt and interpreter document support without granting read-phase writes', async () => {
  const c = convos.createConversation().id
  const facts = getAppAwareness()
  assert.ok(facts.approvalRequired.some(s => /Assign or move.*Space/.test(s)))
  assert.match(awarenessPrompt(), /Imported tasks are read-only/)
  await send(c, 'Can you create or edit tasks and move them to Spaces?', info, request => {
    assert.match(request.messages[0].content!, /phase restriction is not an application limitation/)
    assert.match(request.messages[0].content!, /Assign or move an existing Academic or Personal task/)
    assert.equal(request.tools.some(t => t.function.name.startsWith('propose_')), false)
    return tool('propose_update_task', { taskId: 1, courseId: 1 })
  })
  assert.equal(listProposals(c).length, 0)
})
