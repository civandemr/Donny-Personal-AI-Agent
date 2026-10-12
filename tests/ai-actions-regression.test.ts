import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { setupDb } from './helpers'
import { initDatabase } from '../src/main/db'
import * as tasks from '../src/main/db/tasks'
import {
  createProposal,
  approveProposal,
  rejectProposal,
  getApprovalHistory,
  formatApprovalHistory
} from '../src/main/assistant/approvals'
import { executeTool } from '../src/main/assistant/tools'
import { hasActionIntent, hasExplicitDuplicateIntent } from '../src/main/assistant/intent'
import * as convos from '../src/main/assistant/conversations'

let ctx: { dir: string; cleanup: () => void }
// Proposals belong to a real conversation; tests must mirror that invariant.
const nextConv = (): number => convos.createConversation().id
const countByTitle = (title: string): number => tasks.listTasks().filter((t) => t.title === title).length

before(() => {
  ctx = setupDb()
})

after(() => {
  ctx.cleanup()
})

test('intent gate ignores greetings/thanks and allows action requests', () => {
  assert.equal(hasActionIntent('thanks Donny'), false)
  assert.equal(hasActionIntent('ok great, thanks!'), false)
  assert.equal(hasActionIntent('hello'), false)
  assert.equal(hasActionIntent('what did you do?'), false)
  assert.equal(hasActionIntent('What is due this week?'), false)
  assert.equal(hasActionIntent('Add gym tomorrow at 1 PM.'), true)
  assert.equal(hasActionIntent('Move my gym task to Friday.'), true)
  assert.equal(hasExplicitDuplicateIntent('add another gym tomorrow'), true)
  assert.equal(hasExplicitDuplicateIntent('add gym tomorrow'), false)
})

test('1. create -> approve -> thanks does not create a second proposal', () => {
  const conversation = nextConv()
  const fields = { title: 'Gym', dueDate: '2030-10-13', dueTime: '13:00' }
  const proposal = createProposal({
    conversationId: conversation,
    actionType: 'create_task',
    fields,
    requestText: 'Add gym tomorrow at 1 PM.'
  })
  assert.equal(approveProposal(proposal.id).ok, true)
  assert.equal(countByTitle('Gym'), 1)

  // The bug: "thanks Donny" triggered another proposal. It must not.
  assert.throws(
    () => createProposal({ conversationId: conversation, actionType: 'create_task', fields, requestText: 'thanks Donny' }),
    /No action was requested/i
  )
  assert.throws(
    () =>
      createProposal({
        conversationId: conversation,
        actionType: 'create_task',
        fields,
        requestText: 'great, thank you!'
      }),
    /No action was requested/i
  )
  assert.equal(countByTitle('Gym'), 1, 'thanks must not create a duplicate task')
})

test('2. create -> reject -> thanks makes no changes', () => {
  const conversation = nextConv()
  const proposal = createProposal({
    conversationId: conversation,
    actionType: 'create_task',
    fields: { title: 'Rejected Thing' },
    requestText: 'Add a Rejected Thing task'
  })
  rejectProposal(proposal.id)
  assert.equal(countByTitle('Rejected Thing'), 0)
  assert.throws(
    () =>
      createProposal({
        conversationId: conversation,
        actionType: 'create_task',
        fields: { title: 'Rejected Thing 2' },
        requestText: 'thank you'
      }),
    /No action was requested/i
  )
  assert.equal(countByTitle('Rejected Thing 2'), 0)
})

test('3. approval history reflects the recorded outcome (not model memory)', () => {
  const conversation = nextConv()
  const proposal = createProposal({
    conversationId: conversation,
    actionType: 'create_task',
    fields: { title: 'History Task' },
    requestText: 'Create History Task'
  })
  const result = approveProposal(proposal.id)
  assert.equal(result.ok, true)

  const history = getApprovalHistory({ conversationId: conversation })
  const item = history.find((h) => h.id === proposal.id)
  assert.ok(item, 'proposal should be recorded')
  assert.equal(item!.status, 'approved')
  assert.equal(item!.executedTaskId, result.task!.id)
  assert.equal('fields' in item!, false, 'history must not expose raw fields')

  const context = formatApprovalHistory(history)
  assert.match(context, /approved/)
  assert.match(context, /History Task/)

  const tool = executeTool('get_approval_history', { conversationId: conversation })
  assert.equal(tool.ok, true)
  const proposals = (
    tool.data as { proposals: { id?: string; status: string; summary: string }[] }
  ).proposals
  assert.ok(proposals.some((p) => p.status === 'approved' && p.summary.includes('History Task')))
  assert.ok(
    proposals.every((p) => p.id === undefined),
    'model-facing history must not expose internal proposal ids'
  )
  assert.equal(context.includes(proposal.id), false, 'injected context must not leak proposal ids')
})

test('4. reopening the conversation keeps authoritative approval history', () => {
  const conversation = nextConv()
  const proposal = createProposal({
    conversationId: conversation,
    actionType: 'create_task',
    fields: { title: 'Persisted Outcome' },
    requestText: 'Add Persisted Outcome'
  })
  assert.equal(approveProposal(proposal.id).ok, true)

  // Simulate an app restart (reopen the same database file).
  initDatabase(ctx.dir)

  const history = getApprovalHistory({ conversationId: conversation })
  const item = history.find((h) => h.id === proposal.id)
  assert.ok(item)
  assert.equal(item!.status, 'approved')
  assert.match(formatApprovalHistory(history), /Persisted Outcome/)
})

test('5. duplicate proposal attempts reuse the pending proposal', () => {
  const conversation = nextConv()
  const fields = { title: 'Dup Pending' }
  const first = createProposal({
    conversationId: conversation,
    actionType: 'create_task',
    fields,
    requestText: 'Add Dup Pending'
  })
  const second = createProposal({
    conversationId: conversation,
    actionType: 'create_task',
    fields,
    requestText: 'Add Dup Pending'
  })
  assert.equal(first.id, second.id)
  assert.equal(countByTitle('Dup Pending'), 0, 'still only a proposal')
})

test('6. repeated approval attempts are prevented', () => {
  const conversation = nextConv()
  const proposal = createProposal({
    conversationId: conversation,
    actionType: 'create_task',
    fields: { title: 'Approve Once' },
    requestText: 'Add Approve Once'
  })
  assert.equal(approveProposal(proposal.id).ok, true)
  assert.equal(approveProposal(proposal.id).ok, false)
  assert.equal(countByTitle('Approve Once'), 1)
})

test('7. explicit duplicate requests are allowed; equivalent tasks are not silently duplicated', () => {
  const conversation = nextConv()
  const fields = { title: 'Yoga', dueDate: '2030-11-11', dueTime: '13:00' }
  const first = createProposal({
    conversationId: conversation,
    actionType: 'create_task',
    fields,
    requestText: 'Add yoga on 2030-11-11 at 13:00'
  })
  assert.equal(approveProposal(first.id).ok, true)
  assert.equal(countByTitle('Yoga'), 1)

  // Same request again without explicit duplicate intent -> refused, not silent.
  assert.throws(
    () =>
      createProposal({
        conversationId: conversation,
        actionType: 'create_task',
        fields,
        requestText: 'Add yoga on 2030-11-11 at 13:00'
      }),
    /already exists/i
  )
  assert.equal(countByTitle('Yoga'), 1)

  // Explicitly requested duplicate -> allowed.
  const dup = createProposal({
    conversationId: conversation,
    actionType: 'create_task',
    fields,
    requestText: 'Add another yoga on 2030-11-11 at 13:00'
  })
  assert.notEqual(dup.id, first.id)
  assert.equal(approveProposal(dup.id).ok, true)
  assert.equal(countByTitle('Yoga'), 2)
})

test('8. interrupted streaming and retry never double-creates', () => {
  const conversation = nextConv()
  const fields = { title: 'Retry Task', dueDate: '2030-12-12' }
  const request = 'Create Retry Task for 2030-12-12'

  const first = createProposal({ conversationId: conversation, actionType: 'create_task', fields, requestText: request })
  // Retry while the first proposal is still pending -> no duplicate.
  const retryPending = createProposal({
    conversationId: conversation,
    actionType: 'create_task',
    fields,
    requestText: request
  })
  assert.equal(retryPending.id, first.id)

  assert.equal(approveProposal(first.id).ok, true)
  // Retry after approval -> equivalent task exists, refuse silently duplicating.
  assert.throws(
    () => createProposal({ conversationId: conversation, actionType: 'create_task', fields, requestText: request }),
    /already exists/i
  )
  assert.equal(countByTitle('Retry Task'), 1)
})
