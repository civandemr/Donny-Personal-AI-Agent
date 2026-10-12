import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { setupDb } from './helpers'
import {
  assertCompleted,
  assertTaskId,
  validateTaskInput,
  validateTaskPatch
} from '../src/main/taskInputValidation'
import { executeTool, TOOL_DEFINITIONS } from '../src/main/assistant/tools'
import * as tasks from '../src/main/db/tasks'

let ctx: { dir: string; cleanup: () => void }

before(() => {
  ctx = setupDb()
})

after(() => {
  ctx.cleanup()
})

test('valid task input is accepted and normalized', () => {
  const input = validateTaskInput({
    title: '  Read chapter  ',
    notes: 'chapter 3',
    priority: 'high',
    category: 'academic',
    courseId: 1,
    dueDate: '2030-01-02',
    dueTime: '13:00'
  })
  assert.equal(input.title, 'Read chapter')
  assert.equal(input.dueDate, '2030-01-02')
  assert.equal(input.dueTime, '13:00')
  assert.equal(input.courseId, 1)

  const nulls = validateTaskInput({ title: 'T', courseId: null, dueDate: null, dueTime: null })
  assert.equal(nulls.courseId, null)
  assert.equal(nulls.dueDate, null)
  assert.equal(nulls.dueTime, null)
})

test('malformed task input is rejected', () => {
  const reject = [
    undefined,
    null,
    'text',
    [],
    {},
    { title: '' },
    { title: '   ' },
    { title: 'x'.repeat(201) },
    { title: 't', notes: 'x'.repeat(4001) },
    { title: 't', id: 5 },
    { title: 't', sql: 'DROP TABLE tasks' },
    { title: 't', priority: 'someday' },
    { title: 't', category: 'other' },
    { title: 't', courseId: 0 },
    { title: 't', courseId: -1 },
    { title: 't', courseId: 1.5 },
    { title: 't', courseId: '1' },
    { title: 't', courseId: 999999 },
    { title: 't', dueDate: 'tomorrow' },
    { title: 't', dueDate: '2030-13-01' },
    { title: 't', dueDate: '2030-02-30' },
    { title: 't', dueTime: '25:00' },
    { title: 't', dueTime: '9:00' },
    { title: 't', dueTime: '1pm' },
    { title: 't', dueTime: '13:00' }
  ]
  for (const input of reject) {
    assert.throws(() => validateTaskInput(input), `should reject: ${JSON.stringify(input)}`)
  }
})

test('valid task patch is accepted; malformed patches are rejected', () => {
  assert.deepEqual(validateTaskPatch({ title: 'New Title' }), { title: 'New Title' })
  assert.deepEqual(validateTaskPatch({ completed: true }), { completed: true })
  assert.deepEqual(validateTaskPatch({ dueDate: '2030-05-05', dueTime: '09:30' }), {
    dueDate: '2030-05-05',
    dueTime: '09:30'
  })

  const reject = [
    undefined,
    null,
    [],
    {},
    { title: '' },
    { notez: 'typo' },
    { completed: 'true' },
    { completed: 1 },
    { priority: 'whenever' },
    { courseId: 0 },
    { courseId: 424242 },
    { dueDate: '05/05/2030' },
    { dueTime: '23:99' },
    { dueDate: null, dueTime: '10:00' }
  ]
  for (const patch of reject) {
    assert.throws(() => validateTaskPatch(patch), `should reject: ${JSON.stringify(patch)}`)
  }
})

test('task ids and completion flags are validated', () => {
  assert.equal(assertTaskId(1), 1)
  assert.equal(assertTaskId(999), 999)
  for (const bad of [0, -1, 1.5, '1', NaN, Infinity, undefined, null]) {
    assert.throws(() => assertTaskId(bad), `should reject id: ${String(bad)}`)
  }
  assert.equal(assertCompleted(true), true)
  assert.equal(assertCompleted(false), false)
  for (const bad of ['true', 1, 0, undefined, null]) {
    assert.throws(() => assertCompleted(bad), `should reject completed: ${String(bad)}`)
  }
})

test('AI tools cannot reach task mutation handlers', () => {
  const before = tasks.listTasks().length
  assert.equal(executeTool('tasks:create', { title: 'x' }).ok, false)
  assert.equal(executeTool('tasks:delete', { id: 1 }).ok, false)
  assert.equal(executeTool('tasks:update', { id: 1, title: 'x' }).ok, false)
  assert.equal(tasks.listTasks().length, before)

  const readOnly = new Set([
    'list_tasks',
    'find_tasks',
    'get_upcoming_deadlines',
    'get_tasks_by_course',
    'get_calendar_events',
    'list_courses',
    'get_approval_history',
    'get_capabilities',
    'get_integration_status',
    'get_user_profile'
  ])
  for (const tool of TOOL_DEFINITIONS) {
    assert.equal(tool.name.includes(':'), false, 'tool names must not be IPC channels')
    if (tool.requiresApproval) {
      assert.match(tool.name, /^propose_/, 'write-capable tools must be proposals')
    } else {
      assert.ok(readOnly.has(tool.name), `unexpected non-read-only tool: ${tool.name}`)
    }
  }
})
