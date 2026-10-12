import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { setupDb } from './helpers'
import { initDatabase, getDb } from '../src/main/db'
import * as tasks from '../src/main/db/tasks'
import * as courses from '../src/main/db/courses'
import {
  createProposal,
  approveProposal,
  editProposal,
  rejectProposal,
  listProposals,
  validateFields,
  parseProposalToolArgs
} from '../src/main/assistant/approvals'
import { executeTool } from '../src/main/assistant/tools'
import * as convos from '../src/main/assistant/conversations'

let ctx: { dir: string; cleanup: () => void }
// Proposals belong to a real conversation; tests must mirror that invariant.
const nextConv = (): number => convos.createConversation().id

before(() => {
  ctx = setupDb()
})

after(() => {
  ctx.cleanup()
})

function countTasks(): number {
  return tasks.listTasks().length
}

test('create proposal does not modify the database until approved', () => {
  const before = countTasks()
  const proposal = createProposal({
    conversationId: nextConv(),
    actionType: 'create_task',
    fields: { title: 'Gym', dueDate: '2030-01-02', dueTime: '13:00', category: 'personal' }
  })
  assert.equal(proposal.status, 'pending')
  assert.equal(countTasks(), before, 'no task should exist before approval')
  assert.equal(tasks.listTasks().some((t) => t.title === 'Gym'), false)

  const result = approveProposal(proposal.id)
  assert.equal(result.ok, true)
  assert.equal(result.proposal.status, 'approved')
  assert.equal(countTasks(), before + 1)
  const created = tasks.listTasks().find((t) => t.title === 'Gym')!
  assert.equal(created.dueDate, '2030-01-02')
  assert.equal(created.dueTime, '13:00')
})

test('update proposal applies old → new after approval', () => {
  const target = courses.listCourses()[0]
  const task = tasks.createTask({ title: 'SSN Appointment', category: 'academic', courseId: target.id })
  const proposal = createProposal({
    conversationId: nextConv(),
    actionType: 'update_task',
    taskId: task.id,
    fields: { dueTime: '11:50', dueDate: '2030-03-03' }
  })
  assert.equal(proposal.before?.dueTime, null)
  assert.equal(tasks.getTask(task.id)!.dueTime, null)
  const result = approveProposal(proposal.id)
  assert.equal(result.ok, true)
  assert.equal(tasks.getTask(task.id)!.dueTime, '11:50')
})

test('complete and reopen proposals toggle completion', () => {
  const task = tasks.createTask({ title: 'Assignment 3' })
  const complete = createProposal({
    conversationId: nextConv(),
    actionType: 'complete_task',
    taskId: task.id,
    fields: { completed: true }
  })
  assert.equal(approveProposal(complete.id).ok, true)
  assert.equal(tasks.getTask(task.id)!.completed, true)

  const reopen = createProposal({
    conversationId: nextConv(),
    actionType: 'complete_task',
    taskId: task.id,
    fields: { completed: false }
  })
  assert.equal(approveProposal(reopen.id).ok, true)
  assert.equal(tasks.getTask(task.id)!.completed, false)
})

test('rejection makes no changes and cannot execute later', () => {
  const task = tasks.createTask({ title: 'Reject Me' })
  const proposal = createProposal({
    conversationId: nextConv(),
    actionType: 'update_task',
    taskId: task.id,
    fields: { title: 'Should Not Apply' }
  })
  const rejected = rejectProposal(proposal.id)
  assert.equal(rejected.status, 'rejected')
  assert.equal(tasks.getTask(task.id)!.title, 'Reject Me')
  const attempt = approveProposal(proposal.id)
  assert.equal(attempt.ok, false)
  assert.equal(tasks.getTask(task.id)!.title, 'Reject Me')
})

test('edited proposal approval applies the edited values', () => {
  const task = tasks.createTask({ title: 'Original Title' })
  const proposal = createProposal({
    conversationId: nextConv(),
    actionType: 'update_task',
    taskId: task.id,
    fields: { title: 'First Idea' }
  })
  const edited = editProposal(proposal.id, { title: 'Edited Before Approve' })
  assert.equal(edited.fields.title, 'Edited Before Approve')
  assert.equal(approveProposal(proposal.id).ok, true)
  assert.equal(tasks.getTask(task.id)!.title, 'Edited Before Approve')
})

test('ambiguous titles are surfaced as multiple candidates', () => {
  tasks.createTask({ title: 'Duplicate Thing' })
  tasks.createTask({ title: 'Duplicate Thing' })
  const result = executeTool('find_tasks', { query: 'Duplicate Thing' })
  assert.equal(result.ok, true)
  const matches = (result.data as { matches: { id: number }[] }).matches
  assert.equal(matches.length, 2)
  assert.notEqual(matches[0].id, matches[1].id)
})

test('update proposals require an explicit existing task id', () => {
  assert.throws(
    () => createProposal({ conversationId: nextConv(), actionType: 'update_task', fields: { title: 'x' } }),
    /taskId/
  )
  assert.throws(
    () =>
      createProposal({
        conversationId: nextConv(),
        actionType: 'update_task',
        taskId: 999999,
        fields: { title: 'x' }
      }),
    /not found/
  )
})

test('duplicate approval attempts are prevented', () => {
  const task = tasks.createTask({ title: 'Once Only' })
  const proposal = createProposal({
    conversationId: nextConv(),
    actionType: 'update_task',
    taskId: task.id,
    fields: { notes: 'first' }
  })
  assert.equal(approveProposal(proposal.id).ok, true)
  const second = approveProposal(proposal.id)
  assert.equal(second.ok, false)
  assert.equal(tasks.getTask(task.id)!.notes, 'first')
})

test('expired proposals cannot be approved', () => {
  const task = tasks.createTask({ title: 'Expiring' })
  const proposal = createProposal({
    conversationId: nextConv(),
    actionType: 'update_task',
    taskId: task.id,
    fields: { title: 'Nope' }
  })
  getDb()
    .prepare('UPDATE approvals SET expires_at = ? WHERE id = ?')
    .run('2000-01-01T00:00:00.000Z', proposal.id)
  const result = approveProposal(proposal.id)
  assert.equal(result.ok, false)
  assert.equal(result.proposal.status, 'expired')
  assert.equal(tasks.getTask(task.id)!.title, 'Expiring')
})

test('stale updates are rejected when the task changed since proposal', () => {
  const task = tasks.createTask({ title: 'Stale Target' })
  const proposal = createProposal({
    conversationId: nextConv(),
    actionType: 'update_task',
    taskId: task.id,
    fields: { dueDate: '2030-06-06' }
  })
  tasks.updateTask(task.id, { title: 'Changed Externally' })
  const result = approveProposal(proposal.id)
  assert.equal(result.ok, false)
  assert.match(result.error ?? '', /changed/i)
  assert.equal(tasks.getTask(task.id)!.dueDate, null, 'stale proposal must not apply')
})

test('invalid tool arguments are rejected', () => {
  assert.throws(() => validateFields('create_task', { title: 'x', priority: 'someday' }), /priority/)
  assert.throws(() => validateFields('create_task', { title: 'x', dueDate: 'tomorrow' }), /dueDate/)
  assert.throws(() => validateFields('create_task', { title: 'x', dueTime: '25:00' }), /dueTime/)
  assert.throws(() => validateFields('create_task', { title: 'x', sql: 'DROP TABLE tasks' }), /Unsupported/)
  assert.throws(() => validateFields('create_task', {}), /title/)
  assert.throws(() => validateFields('create_task', { title: 'x', dueTime: '12:00' }), /dueTime requires/)
})

test('unsupported/unauthorized actions are refused', () => {
  assert.throws(
    () => createProposal({ conversationId: nextConv(), actionType: 'delete_task' as never, fields: {} }),
    /Unsupported action/
  )
  assert.throws(() => parseProposalToolArgs('propose_nuke', {}), /Unknown proposal tool/)
  assert.throws(() => approveProposal('does-not-exist'), /not found/)
})

test('task deletion between proposal and approval fails cleanly (transaction rollback)', () => {
  const task = tasks.createTask({ title: 'Will Vanish' })
  const proposal = createProposal({
    conversationId: nextConv(),
    actionType: 'update_task',
    taskId: task.id,
    fields: { title: 'Ghost' }
  })
  tasks.deleteTask(task.id)
  const countBefore = countTasks()
  const result = approveProposal(proposal.id)
  assert.equal(result.ok, false)
  assert.equal(result.proposal.status, 'failed')
  assert.equal(countTasks(), countBefore)
})

test('Brightspace / imported tasks cannot be modified via AI Actions', () => {
  const result = getDb()
    .prepare(
      `INSERT INTO tasks (title, notes, priority, category, due_date, created_at, external_source, external_id)
       VALUES ('Imported Event', '', 'medium', 'academic', '2030-01-01', ?, 'brightspace', 'evt-1')`
    )
    .run(new Date().toISOString())
  const id = Number(result.lastInsertRowid)
  assert.throws(
    () =>
      createProposal({
        conversationId: nextConv(),
        actionType: 'update_task',
        taskId: id,
        fields: { title: 'Hijack' }
      }),
    /Brightspace/
  )
})

test('proposal tools never write through the generic tool executor', () => {
  const before = countTasks()
  const result = executeTool('propose_create_task', { title: 'Sneaky' })
  assert.equal(result.ok, false)
  assert.equal(countTasks(), before)
})

test('date-only tasks keep no time, and proposals persist across restart', () => {
  const conversation = nextConv()
  const proposal = createProposal({
    conversationId: conversation,
    actionType: 'create_task',
    fields: { title: 'Date Only', dueDate: '2030-09-09' }
  })
  // Reopen the same database file (simulates an app restart).
  initDatabase(ctx.dir)
  const persisted = listProposals(conversation).find((p) => p.id === proposal.id)
  assert.ok(persisted, 'proposal should persist across restart')
  assert.equal(persisted!.status, 'pending')

  const result = approveProposal(proposal.id)
  assert.equal(result.ok, true)
  const created = tasks.listTasks().find((t) => t.title === 'Date Only')!
  assert.equal(created.dueDate, '2030-09-09')
  assert.equal(created.dueTime, null, 'date-only tasks must not get a midnight time')

  // A resolved proposal must never become executable again.
  assert.equal(approveProposal(proposal.id).ok, false)
})

test('duplicate proposals for the same pending action are de-duplicated', () => {
  const conversation = nextConv()
  const fields = { title: 'Deduped Task' }
  const first = createProposal({ conversationId: conversation, actionType: 'create_task', fields })
  const second = createProposal({ conversationId: conversation, actionType: 'create_task', fields })
  assert.equal(first.id, second.id)
})
