import { test, before, after, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { setupDb } from './helpers'
import { getDb } from '../src/main/db'
import * as tasks from '../src/main/db/tasks'
import * as reminders from '../src/main/db/reminders'
import {
  reminderChoiceFrom,
  reminderExplanation,
  reminderIsDue,
  reminderRuleFrom
} from '../src/renderer/src/lib/reminders'
import type { TaskReminder } from '../src/shared/types'

let ctx: ReturnType<typeof setupDb>

before(() => {
  ctx = setupDb()
})

afterEach(() => {
  getDb().prepare('DELETE FROM task_reminders').run()
})

after(() => {
  try {
    getDb().close()
  } catch {
    /* already closed */
  }
  ctx.cleanup()
})

function reminder(overrides: Partial<TaskReminder> = {}): TaskReminder {
  return {
    taskId: 1,
    source: 'explicit',
    mode: 'at_due',
    offsetMinutes: null,
    customTime: null,
    enabled: true,
    remindAt: '2030-01-01T09:00:00.000Z',
    snoozedUntil: null,
    effectiveAt: '2030-01-01T09:00:00.000Z',
    deliveryStatus: 'idle',
    deliveryFor: null,
    attemptCount: 0,
    nextAttemptAt: null,
    lastError: null,
    missedAt: null,
    claimedAt: null,
    attemptedAt: null,
    updatedAt: '2030-01-01T08:00:00.000Z',
    ...overrides
  }
}

test('reminder controls map persisted modes to editor choices', () => {
  assert.equal(reminderChoiceFrom(null), 'off')
  assert.equal(reminderChoiceFrom(reminder()), 'at_due')
  assert.equal(reminderChoiceFrom(reminder({ mode: 'before', offsetMinutes: 15 })), '15')
  assert.equal(reminderChoiceFrom(reminder({ mode: 'custom', customTime: '08:30' })), 'custom')
  assert.equal(reminderChoiceFrom(reminder({ enabled: false })), 'off')
})

test('editor choices produce the expected persistence rules', () => {
  assert.equal(reminderRuleFrom('off', '09:00'), null)
  assert.deepEqual(reminderRuleFrom('at_due', '09:00'), { mode: 'at_due' })
  assert.deepEqual(reminderRuleFrom('5', '09:00'), { mode: 'before', offsetMinutes: 5 })
  assert.deepEqual(reminderRuleFrom('60', '09:00'), { mode: 'before', offsetMinutes: 60 })
  assert.deepEqual(reminderRuleFrom('custom', '08:30'), {
    mode: 'custom',
    customTime: '08:30'
  })
})

test('unschedulable reminder selections explain the missing date or time', () => {
  assert.match(reminderExplanation('at_due', null, null, '09:00')!, /due date/)
  assert.match(reminderExplanation('at_due', '2030-01-01', null, '09:00')!, /due time/)
  assert.match(reminderExplanation('before', '2030-01-01', null, '09:00')!, /Custom reminder time/)
  assert.match(reminderExplanation('custom', '2030-01-01', null, '')!, /Choose a reminder time/)
  assert.equal(reminderExplanation('custom', '2030-01-01', null, '08:30'), null)
  assert.equal(reminderExplanation('at_due', '2030-01-01', '09:00', '09:00'), null)
  assert.equal(reminderExplanation('off', null, null, ''), null)
})

test('snooze eligibility ignores missed, disabled, future and snoozed reminders', () => {
  const now = Date.parse('2030-01-01T09:05:00.000Z')
  assert.equal(reminderIsDue(reminder(), now), true)
  assert.equal(reminderIsDue(reminder({ enabled: false }), now), false)
  assert.equal(reminderIsDue(reminder({ missedAt: '2030-01-01T09:04:00.000Z' }), now), false)
  assert.equal(
    reminderIsDue(reminder({ effectiveAt: '2030-01-01T09:10:00.000Z' }), now),
    false
  )
  assert.equal(
    reminderIsDue(
      reminder({ snoozedUntil: '2030-01-01T09:20:00.000Z', effectiveAt: '2030-01-01T09:20:00.000Z' }),
      now
    ),
    false
  )
})

test('a new task reminder is persisted only after the task exists', () => {
  assert.throws(
    () => reminders.createReminder(999999, { mode: 'at_due' }, { timeZone: 'UTC' }),
    /not found/
  )
  const task = tasks.createTask({ title: 'New reminder task', dueDate: '2030-01-01', dueTime: '09:00' })
  const saved = reminders.createReminder(task.id, { mode: 'at_due' }, { timeZone: 'UTC' })
  assert.equal(saved.taskId, task.id)
  assert.equal(saved.remindAt, '2030-01-01T09:00:00.000Z')
})
