import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { setupDb } from './helpers'
import { initDatabase, getDb } from '../src/main/db'
import * as tasks from '../src/main/db/tasks'
import * as convos from '../src/main/assistant/conversations'
import {
  createProposal,
  approveProposal,
  listProposals,
  getApprovalHistory
} from '../src/main/assistant/approvals'

let ctx: { dir: string; cleanup: () => void }
const countByTitle = (title: string): number =>
  tasks.listTasks().filter((t) => t.title === title).length

before(() => {
  ctx = setupDb()
})

after(() => {
  ctx.cleanup()
})

test('deleting a conversation with a pending approval makes it non-executable', () => {
  const conversation = convos.createConversation().id
  const proposal = createProposal({
    conversationId: conversation,
    actionType: 'create_task',
    fields: { title: 'Orphan Pending' },
    requestText: 'Add Orphan Pending'
  })
  assert.equal(proposal.status, 'pending')

  convos.deleteConversation(conversation)

  assert.equal(listProposals(conversation).length, 0)
  assert.throws(() => approveProposal(proposal.id), /not found/i)
  assert.equal(countByTitle('Orphan Pending'), 0, 'no task may be created')
})

test('an approval replayed after deletion is rejected and creates nothing', () => {
  const conversation = convos.createConversation().id
  const proposal = createProposal({
    conversationId: conversation,
    actionType: 'create_task',
    fields: { title: 'Replayed After Delete' },
    requestText: 'Add Replayed After Delete'
  })
  convos.deleteConversation(conversation)

  const first = () => approveProposal(proposal.id)
  assert.throws(first, /not found/i)
  assert.throws(first, /not found/i)
  assert.equal(countByTitle('Replayed After Delete'), 0)
})

test('deleting a conversation with approved actions keeps tasks but drops the history', () => {
  const conversation = convos.createConversation().id
  const proposal = createProposal({
    conversationId: conversation,
    actionType: 'create_task',
    fields: { title: 'Keep My Task' },
    requestText: 'Add Keep My Task'
  })
  const result = approveProposal(proposal.id)
  assert.equal(result.ok, true)
  const taskId = result.task!.id
  assert.equal(countByTitle('Keep My Task'), 1)

  convos.deleteConversation(conversation)

  assert.ok(tasks.getTask(taskId), 'the task must survive conversation deletion')
  assert.equal(tasks.getTask(taskId)!.title, 'Keep My Task')
  assert.equal(getApprovalHistory({ conversationId: conversation }).length, 0)
  assert.throws(() => approveProposal(proposal.id), /not found/i)
})

test('deleting one conversation preserves another conversation and its proposals', () => {
  const keep = convos.createConversation().id
  const remove = convos.createConversation().id
  const kept = createProposal({
    conversationId: keep,
    actionType: 'create_task',
    fields: { title: 'Unrelated Proposal' },
    requestText: 'Add Unrelated Proposal'
  })
  createProposal({
    conversationId: remove,
    actionType: 'create_task',
    fields: { title: 'Doomed Proposal' },
    requestText: 'Add Doomed Proposal'
  })

  convos.deleteConversation(remove)

  const remaining = listProposals(keep)
  assert.equal(remaining.length, 1)
  assert.equal(remaining[0].id, kept.id)
  assert.equal(approveProposal(kept.id).ok, true)
  assert.equal(countByTitle('Unrelated Proposal'), 1)
})

test('deletion is durable across a restart', () => {
  const conversation = convos.createConversation().id
  const proposal = createProposal({
    conversationId: conversation,
    actionType: 'create_task',
    fields: { title: 'Persist Delete' },
    requestText: 'Add Persist Delete'
  })
  convos.deleteConversation(conversation)

  // Reopen the same database file (simulates an app restart).
  initDatabase(ctx.dir)

  assert.equal(listProposals(conversation).length, 0)
  assert.throws(() => approveProposal(proposal.id), /not found/i)
  assert.equal(countByTitle('Persist Delete'), 0)
})

test('a legacy orphan (missing conversation) is refused without side effects', () => {
  const before = tasks.listTasks().length
  const now = new Date()
  getDb()
    .prepare(
      `INSERT INTO approvals
       (id, conversation_id, action_type, status, fields, before, task_id, summary, created_at, expires_at)
       VALUES (?, ?, 'create_task', 'pending', ?, NULL, NULL, ?, ?, ?)`
    )
    .run(
      'orphan-legacy-id',
      999999,
      JSON.stringify({ title: 'Ghost Task' }),
      'Create task: Ghost Task',
      now.toISOString(),
      new Date(now.getTime() + 60_000).toISOString()
    )

  const result = approveProposal('orphan-legacy-id')
  assert.equal(result.ok, false)
  assert.match(result.error ?? '', /no longer available/i)
  assert.equal(result.proposal.status, 'failed')
  assert.equal(tasks.listTasks().length, before, 'orphan must not create a task')
  assert.equal(countByTitle('Ghost Task'), 0)
})
