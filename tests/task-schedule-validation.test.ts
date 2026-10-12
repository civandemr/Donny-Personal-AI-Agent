import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { setupDb } from './helpers'
import { assertScheduleConsistency, validateTaskPatch } from '../src/main/taskInputValidation'
import * as tasks from '../src/main/db/tasks'
import * as convos from '../src/main/assistant/conversations'
import { approveProposal, createProposal, editProposal } from '../src/main/assistant/approvals'

let ctx: { dir: string; cleanup: () => void }
const nextConv = (): number => convos.createConversation().id

before(() => {
  ctx = setupDb()
})

after(() => {
  ctx.cleanup()
})

test('effective schedule consistency (pure)', () => {
  assert.doesNotThrow(() => assertScheduleConsistency({ dueDate: '2030-01-01', dueTime: '10:00' }))
  assert.doesNotThrow(() => assertScheduleConsistency({ dueDate: '2030-01-01', dueTime: null }))
  assert.doesNotThrow(() => assertScheduleConsistency({ dueDate: null, dueTime: null }))
  assert.throws(
    () => assertScheduleConsistency({ dueDate: null, dueTime: '10:00' }),
    /dueTime requires/
  )
})

test('manual patch validation rejects an explicit date=null with a time', () => {
  assert.deepEqual(validateTaskPatch({ dueTime: '10:00' }), { dueTime: '10:00' })
  assert.throws(() => validateTaskPatch({ dueDate: null, dueTime: '10:00' }), /dueTime requires/)
})

test('manual time-only update is allowed on a dated task and rejected on an undated one', () => {
  const dated = tasks.createTask({ title: 'Dated', dueDate: '2030-01-01' })
  // Simulate the IPC handler's effective-schedule check.
  assert.doesNotThrow(() =>
    assertScheduleConsistency({
      dueDate: dated.dueDate,
      dueTime: '10:00'
    })
  )

  const undated = tasks.createTask({ title: 'Undated' })
  assert.throws(
    () => assertScheduleConsistency({ dueDate: undated.dueDate, dueTime: '10:00' }),
    /dueTime requires/
  )
})

test('AI update: time-only update allowed when a date already exists', () => {
  const task = tasks.createTask({ title: 'AI Dated', dueDate: '2030-03-03' })
  const proposal = createProposal({
    conversationId: nextConv(),
    actionType: 'update_task',
    taskId: task.id,
    fields: { dueTime: '09:30' }
  })
  assert.equal(proposal.status, 'pending')
  assert.equal(approveProposal(proposal.id).ok, true)
  assert.equal(tasks.getTask(task.id)!.dueTime, '09:30')
  assert.equal(tasks.getTask(task.id)!.dueDate, '2030-03-03')
})

test('AI update: time-only update on an undated task is rejected', () => {
  const task = tasks.createTask({ title: 'AI Undated' })
  assert.throws(
    () =>
      createProposal({
        conversationId: nextConv(),
        actionType: 'update_task',
        taskId: task.id,
        fields: { dueTime: '09:30' }
      }),
    /dueTime requires/
  )
  assert.equal(tasks.getTask(task.id)!.dueTime, null)
})

test('AI update: editing a proposal cannot create date=null with a time', () => {
  const task = tasks.createTask({ title: 'AI Edit' })
  const proposal = createProposal({
    conversationId: nextConv(),
    actionType: 'update_task',
    taskId: task.id,
    fields: { priority: 'low' }
  })
  assert.throws(
    () => editProposal(proposal.id, { dueTime: '09:30', dueDate: null }),
    /dueTime requires/
  )
})

test('AI approve: an inconsistent edit is refused without mutating the task', () => {
  const task = tasks.createTask({ title: 'AI Approve' })
  const proposal = createProposal({
    conversationId: nextConv(),
    actionType: 'update_task',
    taskId: task.id,
    fields: { priority: 'low' }
  })
  const result = approveProposal(proposal.id, { dueTime: '09:30' })
  assert.equal(result.ok, false)
  assert.match(result.error ?? '', /dueTime requires/)
  assert.equal(tasks.getTask(task.id)!.dueTime, null)
  assert.equal(tasks.getTask(task.id)!.priority, 'medium', 'no partial mutation')
})

test('date-only tasks keep time=null after AI update', () => {
  const task = tasks.createTask({ title: 'Date Only', dueDate: '2030-01-01' })
  const proposal = createProposal({
    conversationId: nextConv(),
    actionType: 'update_task',
    taskId: task.id,
    fields: { dueDate: '2030-02-02' }
  })
  assert.equal(approveProposal(proposal.id).ok, true)
  const after = tasks.getTask(task.id)!
  assert.equal(after.dueDate, '2030-02-02')
  assert.equal(after.dueTime, null)
})
