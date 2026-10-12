import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ApprovalProposal, TaskSnapshot } from '../src/shared/types'
import {
  approvalChangeRows,
  buildEditDraft,
  type CourseLabeler
} from '../src/renderer/src/lib/approvalDiff'

const courses: Record<number, string> = {
  1: 'CS 101 — Intro',
  2: 'CS 202 — Data',
  3: 'CS 303 — Systems'
}
const labelCourse: CourseLabeler = (id) => (id == null ? null : courses[id] ?? null)

function snapshot(partial: Partial<TaskSnapshot> = {}): TaskSnapshot {
  return {
    id: 10,
    title: 'Original',
    notes: '',
    completed: false,
    priority: 'medium',
    category: 'personal',
    courseId: null,
    dueDate: null,
    dueTime: null,
    externalSource: null,
    ...partial
  }
}

function proposal(partial: Partial<ApprovalProposal>): ApprovalProposal {
  return {
    id: 'p1',
    conversationId: 1,
    actionType: 'update_task',
    status: 'pending',
    fields: {},
    before: null,
    taskId: 10,
    courseLabel: null,
    summary: 'summary',
    error: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    expiresAt: '2030-01-01T00:00:00.000Z',
    resolvedAt: null,
    executedTaskId: null,
    ...partial
  }
}

test('create_task rows show every executable field, including course', () => {
  const rows = approvalChangeRows(
    proposal({
      actionType: 'create_task',
      fields: {
        title: 'Essay',
        dueDate: '2030-01-02',
        dueTime: '13:00',
        priority: 'high',
        category: 'academic',
        courseId: 1,
        notes: 'draft'
      }
    }),
    labelCourse
  )
  const byKey = Object.fromEntries(rows.map((r) => [r.key, r]))
  assert.equal(byKey.title.to, 'Essay')
  assert.equal(byKey.dueDate.to, '2030-01-02')
  assert.equal(byKey.dueTime.to, '13:00')
  assert.equal(byKey.priority.to, 'High')
  assert.equal(byKey.category.to, 'Academic')
  assert.equal(byKey.courseId.label, 'Course')
  assert.equal(byKey.courseId.to, 'CS 101 — Intro')
  assert.equal(byKey.notes.to, 'draft')
})

test('update_task shows course reassignment with human-readable labels', () => {
  const rows = approvalChangeRows(
    proposal({ fields: { courseId: 2 }, before: snapshot({ courseId: 1 }) }),
    labelCourse
  )
  assert.equal(rows.length, 1)
  assert.equal(rows[0].label, 'Course')
  assert.equal(rows[0].from, 'CS 101 — Intro')
  assert.equal(rows[0].to, 'CS 202 — Data')
})

test('update_task clearly shows course removal and addition', () => {
  const removed = approvalChangeRows(
    proposal({ fields: { courseId: null }, before: snapshot({ courseId: 1 }) }),
    labelCourse
  )
  assert.equal(removed[0].from, 'CS 101 — Intro')
  assert.equal(removed[0].to, 'No course')

  const added = approvalChangeRows(
    proposal({ fields: { courseId: 3 }, before: snapshot({ courseId: null }) }),
    labelCourse
  )
  assert.equal(added[0].from, 'No course')
  assert.equal(added[0].to, 'CS 303 — Systems')
})

test('update_task covers title, date, time, priority, category and notes', () => {
  const rows = approvalChangeRows(
    proposal({
      fields: {
        title: 'New',
        dueDate: '2030-02-02',
        dueTime: '09:30',
        priority: 'urgent',
        category: 'academic',
        notes: 'n'
      },
      before: snapshot({
        title: 'Old',
        dueDate: '2030-01-01',
        dueTime: '08:00',
        priority: 'low',
        category: 'personal',
        notes: 'o'
      })
    }),
    labelCourse
  )
  const keys = rows.map((r) => r.key).sort()
  assert.deepEqual(keys, ['category', 'dueDate', 'dueTime', 'notes', 'priority', 'title'])
  const byKey = Object.fromEntries(rows.map((r) => [r.key, r]))
  assert.equal(byKey.title.from, 'Old')
  assert.equal(byKey.title.to, 'New')
  assert.equal(byKey.dueTime.from, '08:00')
  assert.equal(byKey.dueTime.to, '09:30')
  assert.equal(byKey.priority.from, 'Low')
  assert.equal(byKey.priority.to, 'Urgent')
})

test('unchanged fields are not shown', () => {
  const rows = approvalChangeRows(
    proposal({
      fields: { dueTime: '10:00' },
      before: snapshot({ dueTime: '10:00', dueDate: '2030-01-01' })
    }),
    labelCourse
  )
  assert.deepEqual(rows, [])
})

test('complete_task shows completion status old → new', () => {
  const opening = approvalChangeRows(
    proposal({
      actionType: 'complete_task',
      fields: { completed: true },
      before: snapshot({ completed: false })
    }),
    labelCourse
  )
  assert.equal(opening.length, 1)
  assert.equal(opening[0].label, 'Status')
  assert.equal(opening[0].from, 'Reopened (not completed)')
  assert.equal(opening[0].to, 'Completed')
})

test('completion edit draft exposes only the completed field', () => {
  const complete = buildEditDraft(
    proposal({ actionType: 'complete_task', fields: { completed: true }, before: snapshot({ completed: false }) })
  )
  assert.deepEqual(Object.keys(complete), ['completed'])
  assert.equal(complete.completed, true)

  const reopen = buildEditDraft(
    proposal({ actionType: 'complete_task', fields: { completed: false }, before: snapshot({ completed: true }) })
  )
  assert.deepEqual(Object.keys(reopen), ['completed'])
  assert.equal(reopen.completed, false)
})

test('update edit draft merges before-state with proposed overrides', () => {
  const draft = buildEditDraft(
    proposal({
      actionType: 'update_task',
      fields: { title: 'New' },
      before: snapshot({ title: 'Old', dueDate: '2030-01-01', courseId: 2 })
    })
  )
  assert.equal(draft.title, 'New')
  assert.equal(draft.dueDate, '2030-01-01')
  assert.equal(draft.courseId, 2)
})

test('corrupt or unknown proposals produce no rows and cannot crash rendering', () => {
  assert.deepEqual(approvalChangeRows(proposal({ actionType: 'update_task', before: null }), labelCourse), [])
  assert.deepEqual(
    approvalChangeRows(proposal({ actionType: 'delete_task' as never, before: null }), labelCourse),
    []
  )
})
