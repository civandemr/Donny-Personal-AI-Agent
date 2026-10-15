import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { setupDb } from './helpers'
import { getDb } from '../src/main/db'
import * as courses from '../src/main/db/courses'
import * as tasks from '../src/main/db/tasks'
import * as feeds from '../src/main/db/feeds'
import * as convos from '../src/main/assistant/conversations'
import { createProposal, approveProposal, rejectProposal, validateFields, listProposals } from '../src/main/assistant/approvals'
import { issueProposalPermit } from '../src/main/assistant/proposalPermit'
import { runConversationTurn } from '../src/main/assistant/chatFlow'
import { executeTool, TOOL_DEFINITIONS } from '../src/main/assistant/tools'
import { approvalChangeRows } from '../src/renderer/src/lib/approvalDiff'
import type { ApprovalProposal, ChatStreamEvent } from '../src/shared/types'

let ctx: ReturnType<typeof setupDb>
before(() => { ctx = setupDb() })
after(() => ctx.cleanup())
function propose(name: string): ApprovalProposal {
  const scope = { conversationId: convos.createConversation().id, actionType: 'create_space' as const,
    taskId: null, fields: { name, color: '#123abc' }, explicitDuplicate: false }
  return createProposal({ ...scope, authorization: issueProposalPermit(scope, 1) })
}

test('Space creation uses scoped single-use authorization and an approval transaction', () => {
  const count = courses.listCourses().length
  assert.throws(() => createProposal({ conversationId: null, actionType: 'create_space', fields: { name: 'Bypass' } }), /authorization/)
  const scope = { conversationId: convos.createConversation().id, actionType: 'create_space' as const,
    taskId: null, fields: { name: 'Fitness', color: '#123abc' }, explicitDuplicate: false }
  const authorization = issueProposalPermit(scope, 1)
  const p = createProposal({ ...scope, authorization })
  assert.equal(courses.listCourses().length, count)
  assert.throws(() => createProposal({ ...scope, authorization }), /reused/)
  assert.deepEqual(approvalChangeRows(p, () => null).map(r => [r.label, r.to]), [['Name', 'Fitness'], ['Color', '#123abc']])
  assert.equal(approveProposal(p.id).ok, true)
  assert.equal(courses.listCourses().length, count + 1)
  assert.equal(approveProposal(p.id).ok, false)
  assert.equal(courses.listCourses().length, count + 1)
})

test('invalid and duplicate names/colors fail on manual and AI paths', () => {
  for (const fields of [{ name: '' }, { name: 'x'.repeat(201) }, { name: 'Invalid', color: 'red' }, { name: 'Invalid', color: null }]) {
    assert.throws(() => validateFields('create_space', fields))
    assert.throws(() => courses.createCourse(fields as never))
  }
  assert.throws(() => validateFields('create_space', { name: 'Bad', courseId: 1 }), /Unsupported/)
  courses.createCourse({ name: 'Duplicate' })
  assert.throws(() => propose(' duplicate '), /already exists/)
  assert.throws(() => courses.createCourse({ name: 'DUPLICATE' }), /already exists/)
  const pending = propose('Race')
  courses.createCourse({ name: 'race' })
  assert.equal(approveProposal(pending.id).ok, false)
  assert.equal(courses.listCourses().filter(c => c.name.toLowerCase() === 'race').length, 1)
})

test('rejection, expiry, corruption and deleted conversation prevent Space execution', () => {
  const rejected = propose('Rejected Space')
  rejectProposal(rejected.id)
  assert.equal(approveProposal(rejected.id).ok, false)
  const expired = propose('Expired Space')
  getDb().prepare('UPDATE approvals SET expires_at = ? WHERE id = ?').run('2000-01-01T00:00:00.000Z', expired.id)
  assert.equal(approveProposal(expired.id).ok, false)
  const corrupt = propose('Corrupt Space')
  getDb().prepare('UPDATE approvals SET fields = ? WHERE id = ?').run('{', corrupt.id)
  assert.equal(approveProposal(corrupt.id).ok, false)
  const orphan = propose('Orphan Space')
  convos.deleteConversation(orphan.conversationId!)
  assert.throws(() => approveProposal(orphan.id), /not found/)
  for (const name of ['Rejected Space', 'Expired Space', 'Corrupt Space', 'Orphan Space']) {
    assert.equal(courses.listCourses().some(c => c.name === name), false)
  }
})

test('conversation prepares Space proposal while reply-phase injected proposals stay read-only', async () => {
  const conversationId = convos.createConversation().id
  const events: ChatStreamEvent[] = []
  await runConversationTurn({ conversationId, text: 'Create a Running Space.', requestId: 'space-test', isCurrent: () => true,
    emit: e => events.push(e), callModel: async request => {
      assert.equal(request.phase, 'interpret')
      return { content: '', toolCalls: [{ id: 'interpret', type: 'function', function: {
        name: 'interpret_task_request', arguments: JSON.stringify({ kind: 'action', language: 'en', actionType: 'create_space', fields: { name: 'Running' } })
      } }] }
    } })
  const event = events.find(e => e.type === 'proposal')
  assert.ok(event?.type === 'proposal')
  assert.equal(event.proposal.fields.color, '#818cf8')
  assert.equal(courses.listCourses().some(c => c.name === 'Running'), false)
  assert.equal(approveProposal(event.proposal.id).ok, true)
  assert.equal(executeTool('propose_create_space', { name: 'Injected' }).ok, false)
})

test('Personal Space association survives manual and approved category changes and read filters', () => {
  const space = courses.createCourse({ name: 'Work' })
  const task = tasks.createTask({ title: 'Work task', category: 'personal', courseId: space.id })
  assert.equal(task.courseId, space.id)
  tasks.updateTask(task.id, { category: 'academic' })
  assert.equal(tasks.getTask(task.id)!.courseId, space.id)
  const p = createProposal({ conversationId: convos.createConversation().id, actionType: 'update_task', taskId: task.id, fields: { category: 'personal' } })
  assert.equal(approveProposal(p.id).ok, true)
  assert.equal(tasks.getTask(task.id)!.courseId, space.id)
  for (const [tool, args] of [['get_tasks_by_course', { course: 'Work' }], ['list_tasks', { courseCode: 'Work' }], ['find_tasks', { query: 'Work task', courseCode: 'Work' }]] as const) {
    const result = executeTool(tool, args)
    assert.equal(result.ok, true)
    assert.match(JSON.stringify(result), /Work task/)
  }
  for (const file of ['TaskEditor', 'QuickAdd', 'ApprovalCard']) {
    const source = readFileSync(`src/renderer/src/components/${file}.tsx`, 'utf8')
    assert.doesNotMatch(source, /category === 'academic' \? courseId : null|category === 'academic' &&/)
  }
})

test('existing Brightspace associations and read-only protection survive Space rename and category support', () => {
  const space = courses.listCourses().find(c => c.code)!
  const task = tasks.upsertExternal({ feedId: null, recurrenceId: null, externalId: 'spaces-ics', title: 'Imported assignment', courseId: space.id, dueDate: '2030-01-01', dueTime: null, notes: '', externalSource: 'brightspace', externalUrl: null })
  const imported = tasks.listTasks().find(t => t.externalId === 'spaces-ics')!
  assert.ok(imported)
  const feed = feeds.createFeed(space.id, 'synthetic-encrypted-url', 'Academic calendar')
  courses.updateCourse(space.id, { name: 'University Space' })
  assert.equal(feeds.getFeed(feed.id)!.courseId, space.id)
  assert.equal(tasks.getTask(imported.id)!.courseId, space.id)
  assert.throws(() => createProposal({ conversationId: convos.createConversation().id, actionType: 'update_task', taskId: imported.id, fields: { title: 'Wrong' } }), /Brightspace/)
  assert.equal(tasks.getTask(imported.id)!.title, 'Imported assignment')
  assert.ok(task)
})

test('generic visible terminology uses Spaces across renderer and tool descriptions', () => {
  function files(dir: string): string[] { return readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]) }
  for (const file of files('src/renderer/src').filter(f => /\.(ts|tsx)$/.test(f))) {
    if (file.endsWith('/brightspace.ts')) continue // actual academic Course page
    const source = readFileSync(file, 'utf8')
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    function visit(n: ts.Node): void {
      if (ts.isJsxText(n) || ts.isStringLiteral(n)) {
        const text = ts.isJsxText(n) ? n.text : n.text
        if (/course link/.test(text)) return // academic Brightspace URL
        if (/^(courses?|Course)$/.test(text) && !(ts.isJsxText(n) || (ts.isJsxAttribute(n.parent) && n.parent.name.getText(ast) === 'label'))) return
        assert.doesNotMatch(text, /\b[Cc]ourses?\b.*\s|\s.*\b[Cc]ourses?\b/, `${file}: ${text}`)
      }
      ts.forEachChild(n, visit)
    }
    visit(ast)
  }
  for (const tool of TOOL_DEFINITIONS) assert.doesNotMatch(tool.description, /\b[Cc]ourses?\b/)
})


test('untrusted read-only reply tools cannot prepare Space proposals', async () => {
  const conversationId = convos.createConversation().id
  let calls = 0
  await runConversationTurn({ conversationId, text: 'What Spaces do I have?', requestId: 'read-spaces', isCurrent: () => true,
    emit: () => {}, callModel: async request => {
      calls++
      if (request.phase === 'interpret') return { content: '', toolCalls: [{ id: 'read', type: 'function', function: {
        name: 'interpret_task_request', arguments: JSON.stringify({ kind: 'information', language: 'en' })
      } }] }
      assert.equal(request.tools.some(t => t.function.name === 'propose_create_space'), false)
      if (calls === 2) return { content: '', toolCalls: [{ id: 'injected', type: 'function', function: {
        name: 'propose_create_space', arguments: JSON.stringify({ name: 'Unauthorized Space' })
      } }] }
      return { content: 'Your Spaces are available in Spaces.', toolCalls: [] }
    } })
  assert.equal(listProposals(conversationId).length, 0)
  assert.equal(courses.listCourses().some(c => c.name === 'Unauthorized Space'), false)
})

test('Space permit cannot be widened to another name, color or action', () => {
  const scope = { conversationId: convos.createConversation().id, actionType: 'create_space' as const,
    taskId: null, fields: { name: 'Scoped', color: '#123abc' }, explicitDuplicate: false }
  for (const fields of [{ name: 'Other', color: '#123abc' }, { name: 'Scoped', color: '#ffffff' }]) {
    const authorization = issueProposalPermit(scope, 1)
    assert.throws(() => createProposal({ ...scope, fields, authorization }), /authorization/)
    assert.throws(() => createProposal({ ...scope, authorization }), /authorization/)
  }
})
