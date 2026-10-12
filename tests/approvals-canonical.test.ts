import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { setupDb } from './helpers'
import { getDb, initDatabase } from '../src/main/db'
import { createProposal, approveProposal } from '../src/main/assistant/approvals'
import * as tasks from '../src/main/db/tasks'
import * as convos from '../src/main/assistant/conversations'

let ctx: { dir: string; cleanup: () => void }

before(() => {
  ctx = setupDb()
})

after(() => {
  ctx.cleanup()
})

function insertPending(id: string, conversationId: number, fields: unknown): void {
  const now = new Date()
  getDb()
    .prepare(
      `INSERT INTO approvals
       (id, conversation_id, action_type, status, fields, before, task_id, summary, created_at, expires_at)
       VALUES (?, ?, 'create_task', 'pending', ?, NULL, NULL, 'test', ?, ?)`
    )
    .run(
      id,
      conversationId,
      JSON.stringify(fields),
      now.toISOString(),
      new Date(now.getTime() + 60_000).toISOString()
    )
}

test('duplicate detection is independent of field key order', () => {
  const conversation = convos.createConversation().id
  // Persisted with reversed key order (as legacy/alternate code might write).
  insertPending('legacy-order', conversation, { dueDate: '2030-01-01', title: 'Zed' })

  const proposal = createProposal({
    conversationId: conversation,
    actionType: 'create_task',
    fields: { title: 'Zed', dueDate: '2030-01-01' }
  })
  assert.equal(proposal.id, 'legacy-order', 'equivalent fields must dedupe regardless of order')
})

test('different field values are not treated as duplicates', () => {
  const conversation = convos.createConversation().id
  insertPending('order-a', conversation, { title: 'Alpha', dueDate: '2030-02-02' })
  const proposal = createProposal({
    conversationId: conversation,
    actionType: 'create_task',
    fields: { title: 'Beta', dueDate: '2030-02-02' }
  })
  assert.notEqual(proposal.id, 'order-a')
})

test('corrupt existing rows never crash duplicate detection', () => {
  const conversation = convos.createConversation().id
  const now = new Date()
  getDb()
    .prepare(
      `INSERT INTO approvals
       (id, conversation_id, action_type, status, fields, before, task_id, summary, created_at, expires_at)
       VALUES (?, ?, 'create_task', 'pending', 'garbage', NULL, NULL, 'test', ?, ?)`
    )
    .run(
      'corrupt-dup',
      conversation,
      now.toISOString(),
      new Date(now.getTime() + 60_000).toISOString()
    )
  const proposal = createProposal({
    conversationId: conversation,
    actionType: 'create_task',
    fields: { title: 'Gamma' }
  })
  assert.notEqual(proposal.id, 'corrupt-dup')
  assert.equal(proposal.status, 'pending')
})

test('explicitly requested duplicates are still created after approval', () => {
  const conversation = convos.createConversation().id
  const fields = { title: 'Yoga', dueDate: '2030-11-11' }
  const first = createProposal({ conversationId: conversation, actionType: 'create_task', fields })
  assert.equal(approveProposal(first.id).ok, true)
  assert.equal(tasks.listTasks().filter((t) => t.title === 'Yoga').length, 1)

  const dup = createProposal({
    conversationId: conversation,
    actionType: 'create_task',
    fields,
    requestText: 'add another one'
  })
  assert.notEqual(dup.id, first.id)
  assert.equal(approveProposal(dup.id).ok, true)
  assert.equal(tasks.listTasks().filter((t) => t.title === 'Yoga').length, 2)
})

test('equivalent pending creations in other conversations are detected', () => {
  const a = convos.createConversation().id, b = convos.createConversation().id
  const fields = { title: 'Cross chat pending', dueDate: '2030-04-01' }
  const first = createProposal({ conversationId: a, actionType: 'create_task', fields })
  assert.throws(() => createProposal({ conversationId: b, actionType: 'create_task', fields: { ...fields, notes: 'different notes' } }), /pending Approval Card/)
  assert.equal(approveProposal(first.id).ok, true)
})

test('two legacy pending cards cannot both create equivalent tasks', () => {
  const a = convos.createConversation().id, b = convos.createConversation().id
  const fields = { title: 'Legacy cross chat pending', dueDate: '2030-04-01' }
  insertPending('legacy-cross-a', a, fields); insertPending('legacy-cross-b', b, fields)
  assert.equal(approveProposal('legacy-cross-a').ok, true)
  assert.equal(approveProposal('legacy-cross-b').ok, false)
  assert.equal(tasks.listTasks().filter(t => t.title === fields.title).length, 1)
})

test('creation after a card and approval edits both recheck equivalence', () => {
  const c = convos.createConversation().id
  const fields = { title: 'Created while card pending', dueDate: '2030-04-01' }
  const p = createProposal({ conversationId: c, actionType: 'create_task', fields })
  tasks.createTask(fields)
  assert.equal(approveProposal(p.id).ok, false)
  const other = createProposal({ conversationId: c, actionType: 'create_task', fields: { ...fields, title: 'Initially unique' } })
  assert.equal(approveProposal(other.id, { title: fields.title }).ok, false)
})

test('explicit duplicates retain intent across conversations and persistence', () => {
  const a = convos.createConversation().id, b = convos.createConversation().id
  const fields = { title: 'Intentional cross chat copies', dueDate: '2030-04-01' }
  const first = createProposal({ conversationId: a, actionType: 'create_task', fields })
  const second = createProposal({ conversationId: b, actionType: 'create_task', fields, explicitDuplicate: true })
  assert.equal(getDb().prepare('SELECT explicit_duplicate AS allowed FROM approvals WHERE id = ?').get(second.id)!.allowed, 1)
  getDb().close(); initDatabase(ctx.dir)
  assert.equal(approveProposal(first.id).ok, true)
  assert.equal(approveProposal(second.id).ok, true)
  assert.equal(approveProposal(second.id).ok, false)
  assert.equal(tasks.listTasks().filter(t => t.title === fields.title).length, 2)
})

test('an intentional second copy does not reuse the ordinary pending card', () => {
  const c = convos.createConversation().id
  const fields = { title: 'Two deliberate pending copies' }
  const first = createProposal({ conversationId: c, actionType: 'create_task', fields })
  const second = createProposal({ conversationId: c, actionType: 'create_task', fields, explicitDuplicate: true })
  assert.notEqual(first.id, second.id)
  assert.equal(approveProposal(first.id).ok, true)
  assert.equal(approveProposal(second.id).ok, true)
})
