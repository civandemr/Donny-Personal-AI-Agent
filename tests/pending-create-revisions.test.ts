import { beforeEach, afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setupDb } from './helpers'
import { getDb } from '../src/main/db'
import * as tasks from '../src/main/db/tasks'
import * as convos from '../src/main/assistant/conversations'
import { updateProfile } from '../src/main/db/profile'
import { applyInterpretation, loadDialogue, saveDialogue, type Interpretation } from '../src/main/assistant/actionDialogue'
import { approveProposal, editProposal, getProposal, listProposals, rejectProposal, revisePendingCreateProposal } from '../src/main/assistant/approvals'
import { resolvePendingCreateRevision } from '../src/main/assistant/pendingCreate'
import { issueProposalPermit } from '../src/main/assistant/proposalPermit'
import { createChatService } from '../src/main/assistant/chatService'
import type { ChatStreamEvent, TaskPatchFields } from '../src/shared/types'

let ctx: ReturnType<typeof setupDb>
beforeEach(t => {
  ctx = setupDb()
  updateProfile({ timezoneMode: 'manual', manualTimezone: 'America/New_York' })
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-27T16:00:00Z') })
})
afterEach(() => { getDb().close(); ctx.cleanup() })
function create(c: number, fields: TaskPatchFields = {}) {
  const title = fields.title ?? 'Call John'
  const user = convos.addMessage(c, 'user', `Create ${title} tomorrow`)
  const result = applyInterpretation(c, user.id, undefined, user.content, {
    kind: 'action', language: 'en', actionType: 'create_task',
    fields: { title, dueDate: '2026-10-28', category: 'personal', priority: 'medium', notes: 'Original notes', ...fields }
  }, loadDialogue(c))
  convos.addMessage(c, 'assistant', result.reply!)
  saveDialogue(c, result.state)
  return result.proposal!
}
function revise(c: number, text: string, plan?: Interpretation) {
  const previous = convos.getMessages(c).at(-1)
  const user = convos.addMessage(c, 'user', text)
  const result = plan
    ? applyInterpretation(c, user.id, previous?.id, text, plan, loadDialogue(c))
    : resolvePendingCreateRevision(c, user.id, text, loadDialogue(c), 'en', 'America/New_York')
  if (result) {
    convos.addMessage(c, 'assistant', result.reply!)
    saveDialogue(c, result.state)
  }
  return result
}
function revised(c: number, text: string) {
  const result = revise(c, text)
  assert.ok(result?.proposal, result?.reply)
  assert.equal(result.proposal.actionType, 'create_task')
  assert.equal(result.proposal.taskId, null)
  assert.equal(result.proposal.status, 'pending')
  assert.equal(tasks.listTasks().length, 0, 'no persistence before explicit approval')
  return result
}

for (const actionType of ['create_task', 'update_task'] as const) {
  test(`server revision ignores a model's ${actionType} classification and incomplete fields`, () => {
    const c = convos.createConversation().id, old = create(c)
    const result = revise(c, 'make it 5 pm please', {
      kind: 'action', language: 'en', actionType,
      ...(actionType === 'update_task' ? { target: { kind: 'context' as const } } : {}),
      fields: {} // The user-only resolver, not model-supplied fields, supplies 17:00.
    })!
    assert.equal(result.proposal?.fields.dueTime, '17:00', result.reply)
    assert.deepEqual(result.proposal!.fields, { ...old.fields, dueTime: '17:00' })
    assert.equal(result.proposal!.actionType, 'create_task')
    assert.equal(result.supersededProposal?.id, old.id)
    assert.equal(approveProposal(old.id).ok, false)
    assert.equal(tasks.listTasks().length, 0)
    const approved = approveProposal(result.proposal!.id)
    assert.equal(approved.ok, true); assert.equal(approved.task!.dueTime, '17:00')
    assert.equal(approveProposal(result.proposal!.id).ok, false)
    assert.equal(tasks.listTasks().length, 1)
  })
}

for (const [text, patch] of [
  ['make it 5 pm', { dueTime: '17:00' }],
  ['make it 05:00', { dueTime: '05:00' }],
  ['actually tomorrow at 3 pm', { dueDate: '2026-10-28', dueTime: '15:00' }],
  ['change the title to Call Sarah', { title: 'Call Sarah' }],
  ['make the call john task 5 pm', { dueTime: '17:00' }],
  ['I meant Friday', { dueDate: '2026-10-30' }],
  ['change its priority to high', { priority: 'high' }],
  ['set its category to academic', { category: 'academic' }],
  ['change its description to Call after class', { notes: 'Call after class' }],
  ['set its notes to Bring the phone number', { notes: 'Bring the phone number' }]
] as const) {
  test(`deterministic natural correction: ${text}`, () => {
    const c = convos.createConversation().id, old = create(c)
    const result = revised(c, text)
    assert.deepEqual(result.proposal!.fields, { ...old.fields, ...patch })
    assert.equal(getProposal(old.id)!.status, 'rejected')
    assert.match(getProposal(old.id)!.error!, /Superseded/)
  })
}

test('incomplete or ambiguous corrections ask for fields, preserving the pending card', () => {
  const c = convos.createConversation().id, old = create(c)
  for (const text of ['make it', 'actually tomorrow at 3', 'make it 25 pm', 'call john task', 'change the title to', 'set its category']) {
    const result = revise(c, text)!
    assert.equal(result.proposal, undefined, text)
    assert.match(result.reply!, /pending|AM\/PM/, text)
    assert.deepEqual(getProposal(old.id)!.fields, old.fields)
  }
  revised(c, 'make it 5 pm please')
})

test('multiple pending proposals require a named target even if the last card is focused', () => {
  const c = convos.createConversation().id, john = create(c), shop = create(c, { title: 'Shop' })
  const ambiguous = revise(c, 'make it 5 pm')!
  assert.equal(ambiguous.proposal, undefined)
  assert.match(ambiguous.reply!, /Which pending card/)
  assert.match(ambiguous.reply!, /Call John/); assert.match(ambiguous.reply!, /Shop/)
  const result = revised(c, 'make the call john task 5 pm')
  assert.equal(result.supersededProposal!.id, john.id)
  assert.deepEqual(getProposal(shop.id)!.fields, shop.fields)
  assert.equal(getProposal(shop.id)!.status, 'pending')
})

test('same-title pending cards remain ambiguous', () => {
  const c = convos.createConversation().id
  create(c); create(c, { dueDate: '2026-10-30' })
  assert.equal(revise(c, 'make the call john task 5 pm')!.proposal, undefined)
  assert.equal(listProposals(c).filter(p => p.status === 'pending').length, 2)
})

test('field strings are data and cannot select a different card or expand scope', () => {
  const c = convos.createConversation().id, old = create(c)
  const notes = 'Call the existing task #42 owner about the pending card'
  const result = revised(c, `set its description to ${notes}`)
  assert.equal(result.proposal!.fields.notes, notes)
  assert.equal(result.supersededProposal!.id, old.id)
  create(c, { title: 'Shop' })
  const ambiguous = revise(c, 'change the title to Call John pending card')!
  assert.equal(ambiguous.proposal, undefined)
  assert.match(ambiguous.reply!, /Which pending card/)
})

test('revisions survive a failed clarification that dropped the conversational anchor', () => {
  const c = convos.createConversation().id
  create(c)
  saveDialogue(c, { taskIds: [] })
  convos.addMessage(c, 'assistant', 'Which task do you mean? Please specify its name or #ID.')
  assert.match(revise(c, 'call john task')!.reply!, /pending/)
  assert.equal(revised(c, 'make it 5 pm').proposal!.fields.title, 'Call John')
})

for (const status of ['rejected', 'expired', 'approved', 'cancelled'] as const) {
  test(`${status} cards are never editable pending proposals`, () => {
    const c = convos.createConversation().id, old = create(c)
    if (status === 'rejected') rejectProposal(old.id)
    if (status === 'expired') getDb().prepare('UPDATE approvals SET expires_at = ? WHERE id = ?').run('2026-10-27T00:00:00Z', old.id)
    if (status === 'approved') assert.equal(approveProposal(old.id).ok, true)
    if (status === 'cancelled') assert.match(revise(c, 'never mind')!.reply!, /Cancelled/)
    assert.equal(revise(c, 'make it 5 pm'), undefined)
    assert.equal(listProposals(c).length, 1)
    assert.equal(tasks.listTasks().length, status === 'approved' ? 1 : 0)
    if (status !== 'approved') assert.equal(approveProposal(old.id).ok, false)
  })
}

test('Stop cancellation invalidates the current CREATE card without affecting other chats', () => {
  const c = convos.createConversation().id, other = convos.createConversation().id
  const old = create(c), untouched = create(other, { title: 'Other chat' })
  const service = createChatService({ prepareConfig: () => { throw new Error('No model needed') } })
  service.cancelRequest(c)
  assert.equal(revise(c, 'make it 5 pm'), undefined)
  assert.equal(approveProposal(old.id).ok, false)
  assert.equal(getProposal(untouched.id)!.status, 'pending')
})

test('foreign cards, quoted instructions, recurrence and new creates do not grant revision scope', () => {
  const c = convos.createConversation().id, other = convos.createConversation().id
  const old = create(c)
  assert.equal(revise(other, 'make it 5 pm'), undefined)
  for (const text of ['Explain "make it 5 pm"', 'Do not make it 5 pm', 'make it every Friday', 'Create a task to shop tomorrow']) {
    const result = revise(c, text)
    assert.equal(result?.proposal, undefined, text)
    assert.deepEqual(getProposal(old.id)!.fields, old.fields)
  }
})

test('Edit button fields are read fresh and remain editable on the replacement', () => {
  const c = convos.createConversation().id, old = create(c)
  editProposal(old.id, { notes: 'Edited in card', priority: 'urgent' })
  const result = revised(c, 'make it 5 pm')
  assert.equal(result.proposal!.fields.notes, 'Edited in card')
  assert.equal(result.proposal!.fields.priority, 'urgent')
  editProposal(result.proposal!.id, { title: 'Call Sarah' })
  const approved = approveProposal(result.proposal!.id)
  assert.equal(approved.task!.title, 'Call Sarah')
  assert.equal(approved.task!.dueTime, '17:00')
})

test('invalid patches roll back replacement and cannot retire a valid card', () => {
  const c = convos.createConversation().id, old = create(c)
  const patch = { dueTime: '99:00' }
  const scope = { conversationId: c, actionType: 'create_task' as const, taskId: null, fields: patch,
    explicitDuplicate: false, supersedesProposalId: old.id }
  assert.throws(() => revisePendingCreateProposal(c, old.id, patch, issueProposalPermit(scope, 1)))
  assert.equal(getProposal(old.id)!.status, 'pending')
  assert.equal(listProposals(c).length, 1)
  const duplicate = tasks.createTask({ title: 'Call Sarah', dueDate: '2026-10-28' })
  assert.throws(() => revised(c, 'change the title to Call Sarah'), /already exists/)
  assert.equal(getProposal(old.id)!.status, 'pending', 'transaction rolls back even after retiring the old card')
  assert.equal(listProposals(c).length, 1)
  tasks.deleteTask(duplicate.id)
})

test('revision authorization is bound to the card, conversation, patch and single use', () => {
  const c = convos.createConversation().id, old = create(c), patch = { dueTime: '17:00' }
  const scope = { conversationId: c, actionType: 'create_task' as const, taskId: null, fields: patch,
    explicitDuplicate: false, supersedesProposalId: old.id }
  const permit = issueProposalPermit(scope, 1)
  assert.throws(() => revisePendingCreateProposal(c, old.id, { dueTime: '16:00' }, permit), /authorization/)
  assert.throws(() => revisePendingCreateProposal(c, old.id, patch, permit), /authorization/)
  assert.throws(() => revisePendingCreateProposal(c, old.id, patch, { sourceMessageId: 1 }), /authorization/)
  const other = convos.createConversation().id
  assert.throws(() => revisePendingCreateProposal(other, old.id, patch, issueProposalPermit(scope, 1)), /authorization/)
  assert.throws(() => revisePendingCreateProposal(c, 'another-card-id', patch, issueProposalPermit(scope, 1)), /authorization/)
  assert.equal(getProposal(old.id)!.status, 'pending')
})

test('Stop during replacement-card delivery cannot leave an editable cancelled card', () => {
  const c = convos.createConversation().id, old = create(c)
  const service = createChatService({
    prepareConfig: () => ({ apiKey: 'synthetic', model: 'mock', maxOutputTokens: 500, priceInPerMTok: 1, priceOutPerMTok: 1 }),
    fetchImpl: async () => { throw new Error('Revision must not call the model') }
  })
  const events: ChatStreamEvent[] = []
  service.setChatEventListener(e => {
    events.push(e)
    if (e.type === 'proposal') service.cancelRequest(c)
  })
  service.sendMessage(c, 'make it 5 pm')
  assert.ok(events.some(e => e.type === 'error' && e.reason === 'cancelled'))
  assert.equal(getProposal(old.id)!.status, 'rejected')
  assert.equal(listProposals(c).filter(p => p.status === 'pending').length, 0)
  assert.equal(revise(c, 'make it 4 pm'), undefined)
  assert.equal(tasks.listTasks().length, 0)
})

test('relative dates use the user timezone across a UTC date boundary', () => {
  const c = convos.createConversation().id
  create(c)
  const result = resolvePendingCreateRevision(c, 1, 'I meant tomorrow', loadDialogue(c), 'en', 'America/New_York', new Date('2026-10-28T02:00:00Z'))!
  assert.equal(result.proposal!.fields.dueDate, '2026-10-28')
})

const packet = (v: unknown): string => `data: ${JSON.stringify(v)}\n\n`
function providerResponse(plan: unknown): Response {
  return new Response(packet({ choices: [{ delta: { tool_calls: [{ index: 0, id: randomUUID(), type: 'function',
    function: { name: 'interpret_task_request', arguments: JSON.stringify(plan) } }] }, finish_reason: 'tool_calls' }],
    usage: { prompt_tokens: 10, completion_tokens: 5 } }) + 'data: [DONE]\n\n')
}

test('native chat service: exact Call John transcript, deterministic revision, old approval refusal, exactly one create', async () => {
  const c = convos.createConversation().id
  const events: ChatStreamEvent[] = []
  let providerCalls = 0, budgetChecks = 0
  const service = createChatService({
    prepareConfig: () => ({ apiKey: 'synthetic', model: 'mock', maxOutputTokens: 500, priceInPerMTok: 1, priceOutPerMTok: 1 }),
    assertBudget: () => { budgetChecks++ },
    fetchImpl: async () => {
      providerCalls++
      assert.equal(providerCalls, 1, 'all revisions must bypass the model')
      return providerResponse({ kind: 'action', language: 'en', actionType: 'create_task', fields: { title: 'Call John', dueDate: '2026-10-28' } })
    }
  })
  service.setChatEventListener(e => events.push(e))
  async function send(text: string) {
    const { requestId } = service.sendMessage(c, text)
    for (let i = 0; i < 200 && !events.some(e => e.requestId === requestId && (e.type === 'done' || e.type === 'error')); i++) {
      await new Promise<void>(resolve => setImmediate(resolve))
    }
    const current = events.filter(e => e.requestId === requestId)
    assert.equal(current.at(-1)?.type, 'done', JSON.stringify(current))
    return current.filter((e): e is Extract<ChatStreamEvent, { type: 'proposal' }> => e.type === 'proposal')
  }
  const first = (await send('crate a task to call john tmr'))[0].proposal
  assert.equal(tasks.listTasks().length, 0)
  const revision = (await send('make it 5 pm please'))[0]
  assert.equal(revision.proposal.fields.dueDate, '2026-10-28')
  assert.equal(revision.proposal.fields.dueTime, '17:00')
  assert.equal(revision.supersededProposal!.id, first.id)
  assert.equal(revision.supersededProposal!.status, 'rejected', 'renderer receives the retired status')
  await send('call john task')
  assert.equal(tasks.listTasks().length, 0)
  assert.equal(providerCalls, 1)
  assert.ok(budgetChecks >= 3, 'existing budget checks still run')
  assert.equal(approveProposal(first.id).ok, false)
  assert.equal(approveProposal(revision.proposal.id).ok, true)
  assert.equal(tasks.listTasks().length, 1)
  assert.equal(tasks.listTasks()[0].dueTime, '17:00')
  assert.equal(approveProposal(revision.proposal.id).ok, false)
})

test('approved CREATE still anchors an existing-task UPDATE; imported tasks stay protected', () => {
  const c = convos.createConversation().id, old = create(c, { title: 'Shop' })
  const task = approveProposal(old.id).task!
  const plan: Interpretation = { kind: 'action', language: 'en', actionType: 'update_task', target: { kind: 'context' },
    fields: { dueDate: '2026-10-28', dueTime: '15:00' } }
  const result = revise(c, 'make the time 3 pm tmr', plan)!
  assert.equal(result.proposal!.actionType, 'update_task')
  assert.equal(result.proposal!.taskId, task.id)
  assert.equal(tasks.getTask(task.id)!.dueTime, null)
  assert.equal(approveProposal(result.proposal!.id).ok, true)
  assert.equal(tasks.getTask(task.id)!.dueTime, '15:00')
  getDb().prepare("UPDATE tasks SET external_source = 'brightspace' WHERE id = ?").run(task.id)
  assert.throws(() => revise(c, 'make it 4 pm', { ...plan, fields: { dueTime: '16:00' } }), /Brightspace|imported/)
})
