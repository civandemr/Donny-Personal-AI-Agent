import { test, before, after, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { setupDb } from './helpers'
import type { Task } from '../src/shared/types'
import * as convos from '../src/main/assistant/conversations'
import { approveProposal, createProposal } from '../src/main/assistant/approvals'
import { getDb, initDatabase } from '../src/main/db'
import * as tasks from '../src/main/db/tasks'
import * as reminders from '../src/main/db/reminders'
import {
  ReminderScheduler,
  REMINDER_POLL_MS,
  reminderNotificationBody,
  type ReminderNotificationInput,
  type ReminderNotifier
} from '../src/main/reminders/scheduler'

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

function taskWithReminder(
  title: string,
  dueDate: string,
  dueTime: string,
  mode: reminders.ReminderRuleInput = { mode: 'at_due' }
): Task {
  const task = tasks.createTask({ title, dueDate, dueTime })
  reminders.createReminder(task.id, mode, { timeZone: 'UTC' })
  return task
}

test('due reminders are claimed and shown exactly once; activation opens the task', () => {
  const task = taskWithReminder('Scheduler delivery', '2030-07-01', '09:00')
  const now = new Date('2030-07-01T09:00:00Z')
  const shown: ReminderNotificationInput[] = []
  const opened: number[] = []
  const notifier: ReminderNotifier = {
    isSupported: () => true,
    show: (input) => shown.push(input)
  }
  const scheduler = new ReminderScheduler({
    notifier,
    openTask: (id) => opened.push(id),
    now: () => now,
    getTimeZone: () => 'UTC',
    log: () => {}
  })

  scheduler.reconcile('startup')
  scheduler.reconcile('periodic')
  scheduler.reconcile('resume')

  assert.equal(shown.length, 1)
  assert.equal(shown[0].taskId, task.id)
  assert.equal(shown[0].title, 'Scheduler delivery')
  assert.match(reminderNotificationBody(task), /^Due .*9:00/)
  assert.equal(reminders.getReminder(task.id)!.deliveryStatus, 'attempted')
  assert.equal(reminders.getReminder(task.id)!.attemptCount, 1)

  shown[0].onActivate()
  assert.deepEqual(opened, [task.id])
})

test('unsupported notifications do not claim reminders', () => {
  const task = taskWithReminder('Unsupported delivery', '2030-07-02', '09:00')
  let shown = 0
  const scheduler = new ReminderScheduler({
    notifier: { isSupported: () => false, show: () => { shown += 1 } },
    openTask: () => {},
    now: () => new Date('2030-07-02T09:00:00Z'),
    getTimeZone: () => 'UTC',
    log: () => {}
  })

  scheduler.reconcile('startup')
  assert.equal(shown, 0)
  assert.equal(reminders.getReminder(task.id)!.deliveryStatus, 'idle')
})

test('failed native notifications retry with bounded backoff and record the failure', () => {
  const task = taskWithReminder('Retry delivery', '2030-07-03', '09:00')
  let now = new Date('2030-07-03T09:00:00Z')
  let attempts = 0
  const notifier: ReminderNotifier = {
    isSupported: () => true,
    show: (input) => {
      attempts += 1
      input.onFailed('Notification permission denied')
    }
  }
  const scheduler = new ReminderScheduler({
    notifier,
    openTask: () => {},
    now: () => now,
    getTimeZone: () => 'UTC',
    log: () => {}
  })

  scheduler.reconcile('startup')
  let saved = reminders.getReminder(task.id)!
  assert.equal(attempts, 1)
  assert.equal(saved.deliveryStatus, 'failed')
  assert.equal(saved.lastError, 'Notification permission denied')
  assert.equal(saved.nextAttemptAt, '2030-07-03T09:01:00.000Z')

  now = new Date('2030-07-03T09:00:30Z')
  scheduler.reconcile('timer')
  assert.equal(attempts, 1)

  now = new Date('2030-07-03T09:01:00Z')
  scheduler.reconcile('timer')
  assert.equal(attempts, 2)
  saved = reminders.getReminder(task.id)!
  assert.equal(saved.nextAttemptAt, '2030-07-03T09:06:00.000Z')

  now = new Date('2030-07-03T09:06:00Z')
  scheduler.reconcile('timer')
  assert.equal(attempts, 3)
  saved = reminders.getReminder(task.id)!
  assert.equal(saved.nextAttemptAt, null)
  assert.equal(saved.attemptCount, reminders.MAX_REMINDER_ATTEMPTS)

  now = new Date('2030-07-04T09:00:00Z')
  scheduler.reconcile('timer')
  assert.equal(attempts, 3, 'retries are bounded')
})

test('an async failure after an attempt still records a retryable failure', () => {
  const task = taskWithReminder('Async failure', '2030-07-04', '09:00')
  const now = new Date('2030-07-04T09:00:00Z')
  const shown: ReminderNotificationInput[] = []
  const scheduler = new ReminderScheduler({
    notifier: { isSupported: () => true, show: (input) => shown.push(input) },
    openTask: () => {},
    now: () => now,
    getTimeZone: () => 'UTC',
    log: () => {}
  })

  scheduler.reconcile('startup')
  assert.equal(reminders.getReminder(task.id)!.deliveryStatus, 'attempted')
  shown[0].onFailed('native failure')
  const failed = reminders.getReminder(task.id)!
  assert.equal(failed.deliveryStatus, 'failed')
  assert.equal(failed.lastError, 'native failure')
  assert.ok(failed.nextAttemptAt)
})

test('completed and deleted tasks are never delivered', () => {
  const completed = taskWithReminder('Completed delivery', '2030-07-05', '09:00')
  tasks.setTaskCompleted(completed.id, true)
  const deleted = taskWithReminder('Deleted delivery', '2030-07-06', '09:00')
  tasks.deleteTask(deleted.id)

  let shown = 0
  const scheduler = new ReminderScheduler({
    notifier: { isSupported: () => true, show: () => { shown += 1 } },
    openTask: () => {},
    now: () => new Date('2030-07-06T09:00:00Z'),
    getTimeZone: () => 'UTC',
    log: () => {}
  })
  scheduler.reconcile('startup')
  assert.equal(shown, 0)
})

test('native Snooze postpones only the reminder and cannot duplicate its occurrence', () => {
  const task = taskWithReminder('Native snooze', '2030-07-10', '09:00')
  const now = new Date('2030-07-10T09:00:00Z')
  const shown: ReminderNotificationInput[] = []
  const scheduler = new ReminderScheduler({
    notifier: {
      isSupported: () => true,
      supportsSnoozeAction: () => true,
      show: (input) => shown.push(input)
    },
    openTask: () => {},
    now: () => now,
    getTimeZone: () => 'UTC',
    log: () => {}
  })

  scheduler.reconcile('startup')
  assert.equal(shown.length, 1)
  assert.equal(typeof shown[0].onSnooze, 'function')
  shown[0].onSnooze!()
  const first = reminders.getReminder(task.id)!
  assert.equal(first.snoozedUntil, '2030-07-10T09:15:00.000Z')
  assert.equal(first.effectiveAt, '2030-07-10T09:15:00.000Z')
  assert.equal(first.deliveryStatus, 'idle')
  assert.equal(tasks.getTask(task.id)!.dueTime, '09:00')

  shown[0].onSnooze!()
  assert.equal(reminders.getReminder(task.id)!.snoozedUntil, '2030-07-10T09:15:00.000Z')
  assert.equal(shown.length, 1)
})

test('reminders without a native action expose no native Snooze callback', () => {
  taskWithReminder('Fallback snooze', '2030-07-11', '09:00')
  const shown: ReminderNotificationInput[] = []
  const scheduler = new ReminderScheduler({
    notifier: { isSupported: () => true, show: (input) => shown.push(input) },
    openTask: () => {},
    now: () => new Date('2030-07-11T09:00:00Z'),
    getTimeZone: () => 'UTC',
    log: () => {}
  })
  scheduler.reconcile('startup')
  assert.equal(shown.length, 1)
  assert.equal(shown[0].onSnooze, undefined)
})

test('missed reminders older than 30 minutes are not delivered and keep their rules', () => {
  const old = taskWithReminder('Old missed reminder', '2030-07-12', '11:29')
  const recent = taskWithReminder('Recent missed reminder', '2030-07-12', '11:31')
  const shown: ReminderNotificationInput[] = []
  const scheduler = new ReminderScheduler({
    notifier: { isSupported: () => true, show: (input) => shown.push(input) },
    openTask: () => {},
    now: () => new Date('2030-07-12T12:00:00Z'),
    getTimeZone: () => 'UTC',
    log: () => {}
  })
  scheduler.reconcile('startup')

  assert.equal(shown.length, 1)
  assert.equal(shown[0].taskId, recent.id)
  assert.ok(reminders.getReminder(old.id)!.missedAt)
  assert.equal(reminders.getReminder(old.id)!.mode, 'at_due')
  assert.ok(tasks.getTask(old.id))
  assert.equal(reminders.getReminder(recent.id)!.missedAt, null)
})

test('a delivered occurrence is not shown again after a database restart', () => {
  const task = taskWithReminder('Restart dedupe', '2030-07-13', '09:00')
  const now = new Date('2030-07-13T09:00:00Z')
  let shown = 0
  const notifier: ReminderNotifier = {
    isSupported: () => true,
    show: () => { shown += 1 }
  }
  const scheduler = new ReminderScheduler({
    notifier,
    openTask: () => {},
    now: () => now,
    getTimeZone: () => 'UTC',
    log: () => {}
  })
  scheduler.reconcile('startup')
  assert.equal(shown, 1)

  getDb().close()
  initDatabase(ctx.dir)
  const afterRestart = new ReminderScheduler({
    notifier,
    openTask: () => {},
    now: () => now,
    getTimeZone: () => 'UTC',
    log: () => {}
  })
  afterRestart.reconcile('startup')
  assert.equal(shown, 1)
  assert.equal(reminders.getReminder(task.id)!.deliveryStatus, 'attempted')
})

test('AI-approved task changes reschedule reminders through the task listener', () => {
  const task = tasks.createTask({
    title: 'AI reminder update',
    dueDate: '2030-07-14',
    dueTime: '09:00'
  })
  reminders.createReminder(task.id, { mode: 'at_due' }, { timeZone: 'UTC' })
  const scheduler = new ReminderScheduler({
    notifier: { isSupported: () => true, show: () => {} },
    openTask: () => {},
    now: () => new Date('2030-07-14T08:00:00Z'),
    getTimeZone: () => 'UTC',
    log: () => {}
  })
  tasks.setTaskChangeListener((changed) => scheduler.handleTaskChange(changed.id))
  try {
    const proposal = createProposal({
      conversationId: convos.createConversation().id,
      actionType: 'update_task',
      taskId: task.id,
      fields: { dueTime: '10:00' }
    })
    assert.equal(approveProposal(proposal.id).ok, true)
  } finally {
    tasks.setTaskChangeListener(null)
  }
  assert.equal(reminders.getReminder(task.id)!.remindAt, '2030-07-14T10:00:00.000Z')
})

test('ICS updates reschedule reminders through the task listener', () => {
  const imported = tasks.upsertExternal({
    feedId: null,
    externalId: 'ics-reminder',
    externalSource: 'ics-file',
    recurrenceId: null,
    externalUrl: null,
    title: 'ICS reminder',
    notes: '',
    dueDate: '2030-07-15',
    dueTime: '09:00',
    courseId: null
  })
  reminders.createReminder(imported.id, { mode: 'at_due' }, { timeZone: 'UTC' })
  const scheduler = new ReminderScheduler({
    notifier: { isSupported: () => true, show: () => {} },
    openTask: () => {},
    now: () => new Date('2030-07-15T08:00:00Z'),
    getTimeZone: () => 'UTC',
    log: () => {}
  })
  tasks.setTaskChangeListener((changed) => scheduler.handleTaskChange(changed.id))
  try {
    tasks.upsertExternal({
      feedId: null,
      externalId: 'ics-reminder',
      externalSource: 'ics-file',
      recurrenceId: null,
      externalUrl: null,
      title: 'ICS reminder',
      notes: '',
      dueDate: '2030-07-15',
      dueTime: '11:00',
      courseId: null
    })
  } finally {
    tasks.setTaskChangeListener(null)
  }
  assert.equal(reminders.getReminder(imported.id)!.remindAt, '2030-07-15T11:00:00.000Z')
})

test('scheduler starts a near timer and periodic reconciliation, and stops cleanly', () => {
  taskWithReminder('Future delivery', '2030-07-07', '09:00')
  const now = new Date('2030-07-07T08:50:00Z')
  const intervals: number[] = []
  const timeouts: number[] = []
  const clearedIntervals: unknown[] = []
  const clearedTimeouts: unknown[] = []
  const scheduler = new ReminderScheduler({
    notifier: { isSupported: () => true, show: () => {} },
    openTask: () => {},
    now: () => now,
    getTimeZone: () => 'UTC',
    setInterval: (_handler, timeout) => {
      intervals.push(timeout)
      return 'interval'
    },
    clearInterval: (handle) => clearedIntervals.push(handle),
    setTimeout: (_handler, timeout) => {
      timeouts.push(timeout)
      return 'timer'
    },
    clearTimeout: (handle) => clearedTimeouts.push(handle),
    log: () => {}
  })

  scheduler.start()
  assert.deepEqual(intervals, [REMINDER_POLL_MS])
  assert.equal(timeouts.length, 1)
  assert.ok(timeouts[0] <= 60_000)

  scheduler.stop()
  assert.deepEqual(clearedIntervals, ['interval'])
  assert.deepEqual(clearedTimeouts, ['timer'])
})

test('task changes refresh reminder schedules through the task change listener', () => {
  const task = tasks.createTask({
    title: 'Listener refresh',
    dueDate: '2030-07-09',
    dueTime: '09:00'
  })
  reminders.createReminder(task.id, { mode: 'at_due' }, { timeZone: 'UTC' })
  const scheduler = new ReminderScheduler({
    notifier: { isSupported: () => true, show: () => {} },
    openTask: () => {},
    now: () => new Date('2030-07-09T08:00:00Z'),
    getTimeZone: () => 'UTC',
    log: () => {}
  })
  tasks.setTaskChangeListener((changed) => scheduler.handleTaskChange(changed.id))
  try {
    tasks.updateTask(task.id, { dueTime: '10:00' })
  } finally {
    tasks.setTaskChangeListener(null)
  }
  assert.equal(reminders.getReminder(task.id)!.remindAt, '2030-07-09T10:00:00.000Z')
})

test('timezone changes reschedule persisted reminders', () => {
  const task = tasks.createTask({
    title: 'Timezone refresh',
    dueDate: '2030-07-08',
    dueTime: '09:00'
  })
  reminders.createReminder(task.id, { mode: 'at_due' }, { timeZone: 'America/New_York' })
  assert.equal(reminders.getReminder(task.id)!.remindAt, '2030-07-08T13:00:00.000Z')

  let timeZone = 'America/New_York'
  const scheduler = new ReminderScheduler({
    notifier: { isSupported: () => true, show: () => {} },
    openTask: () => {},
    now: () => new Date('2030-07-08T08:00:00Z'),
    getTimeZone: () => timeZone,
    log: () => {}
  })
  scheduler.reconcile('startup')
  assert.equal(reminders.getReminder(task.id)!.remindAt, '2030-07-08T13:00:00.000Z')

  timeZone = 'UTC'
  scheduler.reconcile('periodic')
  assert.equal(reminders.getReminder(task.id)!.remindAt, '2030-07-08T09:00:00.000Z')
})
