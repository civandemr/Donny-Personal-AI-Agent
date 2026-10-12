import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { setupDb } from './helpers'
import { initDatabase } from '../src/main/db'
import * as tasks from '../src/main/db/tasks'
import * as convos from '../src/main/assistant/conversations'
import {
  approveProposal,
  createProposal,
  editProposal,
  getApprovalHistory,
  getProposal
} from '../src/main/assistant/approvals'

let ctx: { dir: string; cleanup: () => void }
const nextConv = (): number => convos.createConversation().id

before(() => {
  ctx = setupDb()
})

after(() => {
  ctx.cleanup()
})

test('edit -> save -> approve persists the executed fields and summary', () => {
  const task = tasks.createTask({ title: 'Original' })
  const conversation = nextConv()
  const proposal = createProposal({
    conversationId: conversation,
    actionType: 'update_task',
    taskId: task.id,
    fields: { dueDate: '2030-05-05' }
  })

  const edited = editProposal(proposal.id, { title: 'Edited Title', dueDate: '2030-06-06' })
  assert.equal(edited.fields.title, 'Edited Title')
  assert.match(edited.summary, /title/)
  assert.match(edited.summary, /schedule/)

  const result = approveProposal(edited.id)
  assert.equal(result.ok, true)
  assert.equal(tasks.getTask(task.id)!.title, 'Edited Title')
  assert.equal(tasks.getTask(task.id)!.dueDate, '2030-06-06')

  const stored = getProposal(edited.id)!
  assert.deepEqual(stored.fields, { title: 'Edited Title', dueDate: '2030-06-06' })
  assert.equal(stored.summary, edited.summary)
  assert.equal(stored.executedTaskId, task.id)

  const history = getApprovalHistory({ conversationId: conversation })
  assert.equal(history[0].summary, stored.summary)
})

test('edit -> approve directly executes exactly the edited fields', () => {
  const task = tasks.createTask({ title: 'Direct Base' })
  const conversation = nextConv()
  const proposal = createProposal({
    conversationId: conversation,
    actionType: 'update_task',
    taskId: task.id,
    fields: { priority: 'low' }
  })

  const result = approveProposal(proposal.id, { title: 'Direct New', priority: 'high', courseId: 1 })
  assert.equal(result.ok, true)
  assert.equal(tasks.getTask(task.id)!.title, 'Direct New')
  assert.equal(tasks.getTask(task.id)!.priority, 'high')
  assert.equal(tasks.getTask(task.id)!.courseId, 1)

  const stored = getProposal(proposal.id)!
  assert.equal(stored.fields.title, 'Direct New')
  assert.equal(stored.fields.priority, 'high')
  assert.equal(stored.fields.courseId, 1)
  assert.match(stored.summary, /title/)
  assert.match(stored.summary, /priority/)

  const history = getApprovalHistory({ conversationId: conversation })
  assert.equal(history[0].summary, stored.summary)
})

test('task, card and history still agree after a simulated restart', () => {
  const task = tasks.createTask({ title: 'Restart Base' })
  const conversation = nextConv()
  const proposal = createProposal({
    conversationId: conversation,
    actionType: 'update_task',
    taskId: task.id,
    fields: { notes: 'first' }
  })
  const result = approveProposal(proposal.id, { title: 'Restart Final', notes: 'final' })
  assert.equal(result.ok, true)

  // Reopen the same database file (simulates an app restart).
  initDatabase(ctx.dir)

  const taskAfter = tasks.getTask(task.id)!
  const cardAfter = getProposal(proposal.id)!
  const historyAfter = getApprovalHistory({ conversationId: conversation })[0]

  assert.equal(taskAfter.title, 'Restart Final')
  assert.equal(taskAfter.notes, 'final')
  assert.equal(cardAfter.fields.title, 'Restart Final')
  assert.equal(cardAfter.fields.notes, 'final')
  assert.equal(cardAfter.status, 'approved')
  assert.equal(historyAfter.summary, cardAfter.summary)
  assert.equal(historyAfter.status, 'approved')
})
