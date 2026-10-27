import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { setupDb } from './helpers'
import type { Task } from '../src/shared/types'
import { getDb, initDatabase } from '../src/main/db'
import * as courses from '../src/main/db/courses'
import * as tasks from '../src/main/db/tasks'
import * as reminders from '../src/main/db/reminders'
import {
  computeReminderSchedule,
  localDateTimeToUtc,
  normalizeReminderRule
} from '../src/main/reminders/schedule'

let ctx: ReturnType<typeof setupDb>

before(() => {
  ctx = setupDb()
})

after(() => {
  try {
    getDb().close()
  } catch {
    /* already closed */
  }
  ctx.cleanup()
})

function createTask(input: Parameters<typeof tasks.createTask>[0]): Task {
  return tasks.createTask(input)
}

test('at-due and advance reminders resolve to UTC', () => {
  const atDue = computeReminderSchedule({
    dueDate: '2030-06-01',
    dueTime: '09:30',
    mode: 'at_due',
    offsetMinutes: null,
    customTime: null,
    enabled: true,
    timeZone: 'UTC'
  })
  assert.deepEqual(atDue, { remindAt: '2030-06-01T09:30:00.000Z', reason: 'scheduled' })

  const expected: Record<number, string> = {
    5: '2030-06-01T09:25:00.000Z',
    15: '2030-06-01T09:15:00.000Z',
    30: '2030-06-01T09:00:00.000Z',
    60: '2030-06-01T08:30:00.000Z'
  }
  for (const [offset, remindAt] of Object.entries(expected)) {
    const result = computeReminderSchedule({
      dueDate: '2030-06-01',
      dueTime: '09:30',
      mode: 'before',
      offsetMinutes: Number(offset),
      customTime: null,
      enabled: true,
      timeZone: 'UTC'
    })
    assert.equal(result.remindAt, remindAt)
  }

  assert.throws(
    () => normalizeReminderRule({ mode: 'before', offsetMinutes: 10 }),
    /5, 15, 30, or 60/
  )

  const task = createTask({ title: 'Advance reminder', dueDate: '2030-06-01', dueTime: '09:30' })
  const saved = reminders.createReminder(
    task.id,
    { mode: 'before', offsetMinutes: 15 },
    { timeZone: 'UTC' }
  )
  assert.equal(saved.remindAt, '2030-06-01T09:15:00.000Z')
  assert.equal(saved.effectiveAt, saved.remindAt)
  assert.equal(saved.deliveryStatus, 'idle')
})

test('custom reminder times work for date-only tasks', () => {
  const task = createTask({ title: 'Custom reminder', dueDate: '2030-06-02' })
  const saved = reminders.createReminder(
    task.id,
    { mode: 'custom', customTime: '08:15' },
    { timeZone: 'UTC' }
  )
  assert.equal(saved.remindAt, '2030-06-02T08:15:00.000Z')
  assert.equal(saved.customTime, '08:15')
  assert.equal(saved.offsetMinutes, null)

  assert.throws(
    () => reminders.createReminder(task.id, { mode: 'custom', customTime: '24:00' }),
    /HH:MM/
  )
  const invalid = computeReminderSchedule({
    dueDate: '2030-06-02',
    dueTime: null,
    mode: 'custom',
    offsetMinutes: null,
    customTime: '24:00',
    enabled: true,
    timeZone: 'UTC'
  })
  assert.deepEqual(invalid, { remindAt: null, reason: 'invalid_custom_time' })
})

test('missing dates and times are unschedulable without validation crashes', () => {
  const undated = createTask({ title: 'Undated reminder' })
  const missingDate = reminders.createReminder(
    undated.id,
    { mode: 'at_due' },
    { timeZone: 'UTC' }
  )
  assert.equal(missingDate.remindAt, null)
  assert.equal(missingDate.enabled, true)
  assert.deepEqual(reminders.getReminderSchedule(undated.id, { timeZone: 'UTC' }), {
    remindAt: null,
    reason: 'missing_due_date'
  })

  const dateOnly = createTask({ title: 'Date-only reminder', dueDate: '2030-06-03' })
  const missingTime = reminders.createReminder(
    dateOnly.id,
    { mode: 'before', offsetMinutes: 15 },
    { timeZone: 'UTC' }
  )
  assert.equal(missingTime.remindAt, null)
  assert.deepEqual(reminders.getReminderSchedule(dateOnly.id, { timeZone: 'UTC' }), {
    remindAt: null,
    reason: 'missing_due_time'
  })

  const invalidDate = computeReminderSchedule({
    dueDate: '2030-02-30',
    dueTime: '09:00',
    mode: 'at_due',
    offsetMinutes: null,
    customTime: null,
    enabled: true,
    timeZone: 'UTC'
  })
  assert.deepEqual(invalidDate, { remindAt: null, reason: 'invalid_due_date' })
})

test('completion cancels scheduling but preserves the rule; reopening restores it', () => {
  const task = createTask({ title: 'Reopen reminder', dueDate: '2030-06-04', dueTime: '10:00' })
  const created = reminders.createReminder(
    task.id,
    { mode: 'before', offsetMinutes: 30 },
    { timeZone: 'UTC' }
  )
  assert.equal(created.remindAt, '2030-06-04T09:30:00.000Z')

  tasks.setTaskCompleted(task.id, true)
  const completed = reminders.refreshReminderSchedule(task.id, { timeZone: 'UTC' })!
  assert.equal(completed.remindAt, null)
  assert.equal(completed.enabled, true)
  assert.equal(completed.mode, 'before')
  assert.equal(completed.offsetMinutes, 30)
  assert.equal(reminders.claimReminderOccurrence(task.id, { now: new Date('2030-06-04T10:00:00Z') }), null)

  tasks.setTaskCompleted(task.id, false)
  const reopened = reminders.refreshReminderSchedule(task.id, { timeZone: 'UTC' })!
  assert.equal(reopened.remindAt, '2030-06-04T09:30:00.000Z')
  assert.equal(reopened.offsetMinutes, 30)
})

test('disabled reminders keep their rule but cannot be claimed', () => {
  const task = createTask({ title: 'Disabled reminder', dueDate: '2030-06-05', dueTime: '09:00' })
  reminders.createReminder(task.id, { mode: 'at_due' }, { timeZone: 'UTC' })
  const disabled = reminders.updateReminder(task.id, { enabled: false }, { timeZone: 'UTC' })
  assert.equal(disabled.enabled, false)
  assert.equal(disabled.remindAt, null)
  assert.equal(disabled.mode, 'at_due')
  assert.equal(reminders.claimReminderOccurrence(task.id, { now: new Date('2030-06-05T09:01:00Z') }), null)

  const enabled = reminders.updateReminder(task.id, { enabled: true }, { timeZone: 'UTC' })
  assert.equal(enabled.remindAt, '2030-06-05T09:00:00.000Z')
})

test('due-date and due-time edits reschedule while preserving the reminder rule', () => {
  const task = createTask({ title: 'Rescheduled reminder', dueDate: '2030-06-06', dueTime: '09:00' })
  reminders.createReminder(task.id, { mode: 'before', offsetMinutes: 15 }, { timeZone: 'UTC' })

  tasks.updateTask(task.id, { dueDate: '2030-06-07' })
  const movedDate = reminders.refreshReminderSchedule(task.id, { timeZone: 'UTC' })!
  assert.equal(movedDate.remindAt, '2030-06-07T08:45:00.000Z')
  assert.equal(movedDate.offsetMinutes, 15)

  tasks.updateTask(task.id, { dueTime: '11:00' })
  const movedTime = reminders.refreshReminderSchedule(task.id, { timeZone: 'UTC' })!
  assert.equal(movedTime.remindAt, '2030-06-07T10:45:00.000Z')

  tasks.updateTask(task.id, { dueTime: null })
  const missingTime = reminders.refreshReminderSchedule(task.id, { timeZone: 'UTC' })!
  assert.equal(missingTime.remindAt, null)
  assert.equal(missingTime.offsetMinutes, 15)

  tasks.updateTask(task.id, { dueTime: '11:00' })
  const restored = reminders.refreshReminderSchedule(task.id, { timeZone: 'UTC' })!
  assert.equal(restored.remindAt, '2030-06-07T10:45:00.000Z')
})

test('snooze uses an absolute 15-minute UTC instant and enables a new claim', () => {
  const task = createTask({ title: 'Snooze reminder', dueDate: '2030-06-08', dueTime: '09:00' })
  reminders.createReminder(task.id, { mode: 'at_due' }, { timeZone: 'UTC' })

  assert.throws(
    () => reminders.snoozeReminder(task.id, { now: new Date('2030-06-08T08:59:00Z') }),
    /not due yet/
  )
  const snoozed = reminders.snoozeReminder(task.id, {
    now: new Date('2030-06-08T09:01:00Z')
  })
  assert.equal(snoozed.snoozedUntil, '2030-06-08T09:16:00.000Z')
  assert.equal(snoozed.effectiveAt, '2030-06-08T09:16:00.000Z')
  assert.equal(snoozed.deliveryStatus, 'idle')
  assert.equal(
    reminders.claimReminderOccurrence(task.id, { now: new Date('2030-06-08T09:15:00Z') }),
    null
  )

  const claim = reminders.claimReminderOccurrence(task.id, {
    now: new Date('2030-06-08T09:16:00Z')
  })
  assert.equal(claim?.occurrenceAt, '2030-06-08T09:16:00.000Z')

  tasks.setTaskCompleted(task.id, true)
  reminders.refreshReminderSchedule(task.id, { timeZone: 'UTC' })
  assert.throws(
    () => reminders.snoozeReminder(task.id, { now: new Date('2030-06-08T09:17:00Z') }),
    /Completed/
  )
})

test('deleting a task removes its reminder; deleting a Space detaches but preserves tasks and reminders', () => {
  const space = courses.createCourse({ name: 'Reminder Space' })
  const task = createTask({
    title: 'Space reminder',
    dueDate: '2030-06-09',
    dueTime: '09:00',
    courseId: space.id
  })
  const reminder = reminders.createReminder(task.id, { mode: 'at_due' }, { timeZone: 'UTC' })
  courses.deleteCourse(space.id)
  assert.equal(tasks.getTask(task.id)!.courseId, null)
  assert.deepEqual(reminders.getReminder(task.id), reminder)

  const other = createTask({ title: 'Surviving reminder', dueDate: '2030-06-10', dueTime: '09:00' })
  reminders.createReminder(other.id, { mode: 'at_due' }, { timeZone: 'UTC' })
  tasks.deleteTask(task.id)
  assert.equal(reminders.getReminder(task.id), undefined)
  assert.ok(reminders.getReminder(other.id))
})

test('reminders survive a database restart', () => {
  const task = createTask({ title: 'Restart reminder', dueDate: '2030-06-11', dueTime: '09:00' })
  const created = reminders.createReminder(
    task.id,
    { mode: 'custom', customTime: '08:30' },
    { timeZone: 'UTC' }
  )

  getDb().close()
  initDatabase(ctx.dir)

  const reloaded = reminders.getReminder(task.id)
  assert.ok(reloaded)
  assert.equal(reloaded.remindAt, created.remindAt)
  assert.equal(reloaded.mode, 'custom')
  assert.equal(reloaded.customTime, '08:30')
})

test('occurrence claims are atomic and attempts are never treated as receipt', () => {
  const task = createTask({ title: 'Claim reminder', dueDate: '2030-06-12', dueTime: '10:00' })
  reminders.createReminder(task.id, { mode: 'at_due' }, { timeZone: 'UTC' })
  const now = new Date('2030-06-12T10:01:00Z')

  const first = reminders.claimReminderOccurrence(task.id, { now })
  assert.deepEqual(first, {
    taskId: task.id,
    occurrenceAt: '2030-06-12T10:00:00.000Z',
    claimedAt: '2030-06-12T10:01:00.000Z',
    attemptCount: 1
  })
  assert.equal(reminders.claimReminderOccurrence(task.id, { now }), null)
  assert.equal(reminders.markReminderAttempt(task.id, '2030-06-12T09:00:00.000Z', 'attempted'), false)
  assert.equal(
    reminders.markReminderAttempt(task.id, first!.occurrenceAt, 'attempted', {
      now,
      attemptCount: 1
    }),
    true
  )
  const attempted = reminders.getReminder(task.id)!
  assert.equal(attempted.deliveryStatus, 'attempted')
  assert.equal(attempted.attemptedAt, now.toISOString())
  assert.equal(
    reminders.markReminderAttempt(task.id, first!.occurrenceAt, 'failed', {
      now,
      attemptCount: 1,
      retryAt: '2030-06-12T10:02:00.000Z',
      error: 'notification failed'
    }),
    true
  )
  const failed = reminders.getReminder(task.id)!
  assert.equal(failed.deliveryStatus, 'failed')
  assert.equal(failed.lastError, 'notification failed')
  assert.equal(reminders.claimReminderOccurrence(task.id, { now }), null)
  const retry = reminders.claimReminderOccurrence(task.id, {
    now: new Date('2030-06-12T10:02:00Z')
  })
  assert.equal(retry?.attemptCount, 2)
})

test('time zones and DST transitions resolve deterministically', () => {
  assert.equal(
    localDateTimeToUtc('2026-03-07', '09:00', 'America/New_York'),
    '2026-03-07T14:00:00.000Z'
  )
  assert.equal(
    localDateTimeToUtc('2026-03-09', '09:00', 'America/New_York'),
    '2026-03-09T13:00:00.000Z'
  )
  assert.equal(
    localDateTimeToUtc('2026-03-08', '02:30', 'America/New_York'),
    '2026-03-08T07:30:00.000Z'
  )
  assert.equal(
    localDateTimeToUtc('2026-11-01', '01:30', 'America/New_York'),
    '2026-11-01T05:30:00.000Z'
  )

  const advance = computeReminderSchedule({
    dueDate: '2026-03-09',
    dueTime: '09:00',
    mode: 'before',
    offsetMinutes: 60,
    customTime: null,
    enabled: true,
    timeZone: 'America/New_York'
  })
  assert.equal(advance.remindAt, '2026-03-09T12:00:00.000Z')

  const task = createTask({ title: 'DST reminder', dueDate: '2030-03-09', dueTime: '09:00' })
  const saved = reminders.createReminder(
    task.id,
    { mode: 'at_due' },
    { timeZone: 'America/New_York' }
  )
  assert.equal(saved.remindAt, '2030-03-09T14:00:00.000Z')
})

test('existing databases migrate safely, preserve tasks, and gain no implicit reminders', () => {
  const task = createTask({ title: 'Migrated task', dueDate: '2030-06-13', dueTime: '09:00' })
  assert.equal(reminders.getReminder(task.id), undefined)
  const versions = getDb()
    .prepare('SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 4')
    .all() as unknown as { version: number }[]
  const versionList = versions.map((row) => row.version).join(', ')
  getDb().exec(`DROP TABLE task_reminders; DELETE FROM schema_migrations WHERE version IN (${versionList});`)
  getDb().close()

  initDatabase(ctx.dir)

  assert.ok(tasks.getTask(task.id))
  assert.equal(reminders.listReminders().length, 0)
  const migrated = getDb()
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'task_reminders'")
    .get() as unknown as { name: string } | undefined
  assert.equal(migrated?.name, 'task_reminders')
})
