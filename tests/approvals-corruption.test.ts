import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { setupDb } from './helpers'
import { getDb } from '../src/main/db'
import * as tasks from '../src/main/db/tasks'
import * as convos from '../src/main/assistant/conversations'
import { approveProposal, editProposal, listProposals } from '../src/main/assistant/approvals'

let ctx: { dir: string; cleanup: () => void }

before(() => {
  ctx = setupDb()
})

after(() => {
  ctx.cleanup()
})

function insertApproval(row: {
  id: string
  conversationId: number
  actionType: string
  fields: string
  before: string | null
  taskId: number | null
  expiresAt?: string
}): void {
  const now = new Date()
  getDb()
    .prepare(
      `INSERT INTO approvals
       (id, conversation_id, action_type, status, fields, before, task_id, summary, created_at, expires_at)
       VALUES (?, ?, ?, 'pending', ?, ?, ?, 'test', ?, ?)`
    )
    .run(
      row.id,
      row.conversationId,
      row.actionType,
      row.fields,
      row.before,
      row.taskId,
      now.toISOString(),
      row.expiresAt ?? new Date(now.getTime() + 60_000).toISOString()
    )
}

test('a proposal with malformed fields is failed, not executed', () => {
  const conversation = convos.createConversation().id
  insertApproval({
    id: 'corrupt-fields',
    conversationId: conversation,
    actionType: 'create_task',
    fields: 'not-json{',
    before: null,
    taskId: null
  })
  const before = tasks.listTasks().length

  const result = approveProposal('corrupt-fields')
  assert.equal(result.ok, false)
  assert.match(result.error ?? '', /corrupt/i)
  assert.equal(result.proposal.status, 'failed')
  assert.equal(tasks.listTasks().length, before, 'no task may be created from corrupt data')
})

test('a proposal with a malformed snapshot is failed and the task is untouched', () => {
  const task = tasks.createTask({ title: 'Corrupt Snapshot Target' })
  const conversation = convos.createConversation().id
  insertApproval({
    id: 'corrupt-before',
    conversationId: conversation,
    actionType: 'update_task',
    fields: JSON.stringify({ title: 'Hijack' }),
    before: 'not-json{',
    taskId: task.id
  })

  const result = approveProposal('corrupt-before')
  assert.equal(result.ok, false)
  assert.match(result.error ?? '', /corrupt/i)
  assert.equal(result.proposal.status, 'failed')
  assert.equal(tasks.getTask(task.id)!.title, 'Corrupt Snapshot Target')
})

test('editing a corrupt proposal returns a controlled error', () => {
  const conversation = convos.createConversation().id
  insertApproval({
    id: 'corrupt-edit',
    conversationId: conversation,
    actionType: 'create_task',
    fields: 'garbage',
    before: null,
    taskId: null
  })
  assert.throws(() => editProposal('corrupt-edit', { title: 'x' }), /corrupt/i)
})

test('unknown action types are rejected and never executed', () => {
  const conversation = convos.createConversation().id
  insertApproval({
    id: 'unknown-action',
    conversationId: conversation,
    actionType: 'delete_task',
    fields: JSON.stringify({ title: 'X' }),
    before: null,
    taskId: null
  })
  const before = tasks.listTasks().length
  const result = approveProposal('unknown-action')
  assert.equal(result.ok, false)
  assert.match(result.error ?? '', /corrupt/i)
  assert.equal(result.proposal.status, 'failed')
  assert.equal(tasks.listTasks().length, before)
})

test('update proposals with a null snapshot cannot bypass stale checks', () => {
  const task = tasks.createTask({ title: 'Null Snapshot Target' })
  const conversation = convos.createConversation().id
  insertApproval({
    id: 'null-before',
    conversationId: conversation,
    actionType: 'update_task',
    fields: JSON.stringify({ title: 'Hijack' }),
    before: null,
    taskId: task.id
  })
  const result = approveProposal('null-before')
  assert.equal(result.ok, false)
  assert.match(result.error ?? '', /corrupt/i)
  assert.equal(result.proposal.status, 'failed')
  assert.equal(tasks.getTask(task.id)!.title, 'Null Snapshot Target')
})

test('scalar snapshots and scalar field payloads are rejected', () => {
  const task = tasks.createTask({ title: 'Scalar Target' })
  const conversation = convos.createConversation().id
  insertApproval({
    id: 'scalar-before',
    conversationId: conversation,
    actionType: 'update_task',
    fields: JSON.stringify({ title: 'Hijack' }),
    before: '5',
    taskId: task.id
  })
  assert.equal(approveProposal('scalar-before').ok, false)
  assert.equal(tasks.getTask(task.id)!.title, 'Scalar Target')

  insertApproval({
    id: 'scalar-fields',
    conversationId: conversation,
    actionType: 'create_task',
    fields: '7',
    before: null,
    taskId: null
  })
  assert.equal(approveProposal('scalar-fields').ok, false)
})

test('invalid expiry timestamps are treated as corrupt', () => {
  const conversation = convos.createConversation().id
  insertApproval({
    id: 'bad-expiry',
    conversationId: conversation,
    actionType: 'create_task',
    fields: JSON.stringify({ title: 'Never' }),
    before: null,
    taskId: null,
    expiresAt: 'not-a-timestamp'
  })
  const before = tasks.listTasks().length
  const result = approveProposal('bad-expiry')
  assert.equal(result.ok, false)
  assert.match(result.error ?? '', /corrupt/i)
  assert.equal(tasks.listTasks().length, before)
})

test('listing a conversation with corrupt proposals does not throw', () => {
  const conversation = convos.createConversation().id
  insertApproval({
    id: 'corrupt-list',
    conversationId: conversation,
    actionType: 'create_task',
    fields: '[1,2,3]',
    before: 'nonsense',
    taskId: null
  })
  const list = listProposals(conversation)
  assert.equal(list.length, 1)
  assert.deepEqual(list[0].fields, {})
  assert.equal(list[0].before, null)
})
