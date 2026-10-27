import { test, before, after, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { setupDb } from './helpers'
import { getDb } from '../src/main/db'
import * as tasks from '../src/main/db/tasks'
import * as reminders from '../src/main/db/reminders'
import { getPreferences, setPreferences } from '../src/main/db/preferences'
import * as convos from '../src/main/assistant/conversations'
import { approveProposal, createProposal } from '../src/main/assistant/approvals'
import { ReminderScheduler, type ReminderNotifier } from '../src/main/reminders/scheduler'

let ctx: ReturnType<typeof setupDb>
const now = new Date('2030-09-01T12:00:00Z')
const notifier: ReminderNotifier = { isSupported: () => true, show: () => {} }

before(() => {
  ctx = setupDb()
})

afterEach(() => {
  tasks.setTaskCreatedListener(null)
  tasks.setTaskChangeListener(null)
  getDb().prepare('DELETE FROM task_reminders').run()
  setPreferences({ remindersEnabledByDefault: true, defaultReminderTime: '09:00' })
})

after(() => {
  try {
    getDb().close()
  } catch {
    /* already closed */
  }
  ctx.cleanup()
})

function scheduler(): ReminderScheduler {
  return new ReminderScheduler({
    notifier,
    openTask: () => {},
    now: () => now,
    getTimeZone: () => 'UTC',
    log: () => {}
  })
}

test('global reminder preferences default to enabled at 09:00 and validate time input', () => {
  const prefs = getPreferences()
  assert.equal(prefs.remindersEnabledByDefault, true)
  assert.equal(prefs.defaultReminderTime, '09:00')
  assert.throws(() => setPreferences({ defaultReminderTime: '9:00' }), /HH:MM/)
  assert.throws(
    () => setPreferences({ remindersEnabledByDefault: 'yes' as never }),
    /boolean/
  )
})

function registerDefaultListeners(instance: ReminderScheduler): void {
  tasks.setTaskCreatedListener((task) => instance.handleTaskCreated(task.id))
  tasks.setTaskChangeListener((task) => instance.handleTaskChange(task.id))
}

test('manual tasks receive at-due, default-time, and undated reminder preferences', () => {
  const instance = scheduler()
  registerDefaultListeners(instance)

  const timed = tasks.createTask({ title: 'Timed default', dueDate: '2030-09-02', dueTime: '14:30' })
  const dateOnly = tasks.createTask({ title: 'Date-only default', dueDate: '2030-09-03' })
  const undated = tasks.createTask({ title: 'Undated default' })

  const timedReminder = reminders.getReminder(timed.id)!
  assert.equal(timedReminder.source, 'default')
  assert.equal(timedReminder.mode, 'at_due')
  assert.equal(timedReminder.remindAt, '2030-09-02T14:30:00.000Z')
  assert.equal(tasks.getTask(timed.id)!.dueTime, '14:30')

  const dateOnlyReminder = reminders.getReminder(dateOnly.id)!
  assert.equal(dateOnlyReminder.source, 'default')
  assert.equal(dateOnlyReminder.mode, 'custom')
  assert.equal(dateOnlyReminder.customTime, '09:00')
  assert.equal(dateOnlyReminder.remindAt, '2030-09-03T09:00:00.000Z')

  const undatedReminder = reminders.getReminder(undated.id)!
  assert.equal(undatedReminder.source, 'default')
  assert.equal(undatedReminder.enabled, true)
  assert.equal(undatedReminder.remindAt, null)

  tasks.updateTask(undated.id, { dueDate: '2030-09-04', dueTime: '11:00' })
  const scheduled = reminders.getReminder(undated.id)!
  assert.equal(scheduled.mode, 'at_due')
  assert.equal(scheduled.remindAt, '2030-09-04T11:00:00.000Z')
})

test('global defaults can be disabled and a date-only task switches to at-due when a time is added', () => {
  const instance = scheduler()
  registerDefaultListeners(instance)

  setPreferences({ remindersEnabledByDefault: false })
  const disabledDefault = tasks.createTask({ title: 'Default off', dueDate: '2030-09-02', dueTime: '10:00' })
  assert.equal(reminders.getReminder(disabledDefault.id), undefined)

  setPreferences({ remindersEnabledByDefault: true, defaultReminderTime: '08:30' })
  const dateOnly = tasks.createTask({ title: 'Date-only switch', dueDate: '2030-09-03' })
  assert.equal(reminders.getReminder(dateOnly.id)!.customTime, '08:30')
  tasks.updateTask(dateOnly.id, { dueTime: '15:00' })
  assert.equal(reminders.getReminder(dateOnly.id)!.mode, 'at_due')
  assert.equal(reminders.getReminder(dateOnly.id)!.remindAt, '2030-09-03T15:00:00.000Z')
})

test('changing the default time reschedules future default reminders but not explicit rules', () => {
  const instance = scheduler()
  registerDefaultListeners(instance)

  const defaultTask = tasks.createTask({ title: 'Default time', dueDate: '2030-09-05' })
  const explicitTask = tasks.createTask({ title: 'Explicit time', dueDate: '2030-09-06' })
  reminders.updateReminder(
    explicitTask.id,
    { mode: 'custom', customTime: '07:00' },
    { timeZone: 'UTC' }
  )

  setPreferences({ defaultReminderTime: '08:15' })
  reminders.applyDefaultReminderTime({ now, timeZone: 'UTC' })

  assert.equal(reminders.getReminder(defaultTask.id)!.customTime, '08:15')
  assert.equal(reminders.getReminder(defaultTask.id)!.remindAt, '2030-09-05T08:15:00.000Z')
  assert.equal(reminders.getReminder(explicitTask.id)!.source, 'explicit')
  assert.equal(reminders.getReminder(explicitTask.id)!.customTime, '07:00')
  assert.equal(reminders.getReminder(explicitTask.id)!.remindAt, '2030-09-06T07:00:00.000Z')
})

test('completion suppresses default reminders and reopening restores the rule', () => {
  const instance = scheduler()
  registerDefaultListeners(instance)

  const task = tasks.createTask({ title: 'Complete default', dueDate: '2030-09-07', dueTime: '09:00' })
  reminderExists(task.id)
  tasks.setTaskCompleted(task.id, true)
  assert.equal(reminders.getReminder(task.id)!.remindAt, null)
  assert.equal(
    reminders.listDueReminders(new Date('2030-09-07T09:00:00Z')).some((r) => r.taskId === task.id),
    false
  )

  tasks.setTaskCompleted(task.id, false)
  assert.equal(reminders.getReminder(task.id)!.remindAt, '2030-09-07T09:00:00.000Z')
})

function reminderExists(taskId: number): void {
  assert.ok(reminders.getReminder(taskId))
}

test('new imported tasks get future defaults, past imported tasks do not, and existing tasks are untouched', () => {
  const existing = tasks.createTask({
    title: 'Existing before defaults',
    dueDate: '2030-09-08',
    dueTime: '09:00'
  })
  const instance = scheduler()
  registerDefaultListeners(instance)
  assert.equal(reminders.getReminder(existing.id), undefined, 'no retroactive reminder')
  tasks.updateTask(existing.id, { title: 'Existing edited after defaults' })
  assert.equal(reminders.getReminder(existing.id), undefined, 'editing does not add a default')

  const futureImported = tasks.upsertExternal({
    feedId: null,
    externalId: 'default-future',
    externalSource: 'ics-file',
    recurrenceId: null,
    externalUrl: null,
    title: 'Future imported',
    notes: '',
    dueDate: '2030-09-09',
    dueTime: '14:00',
    courseId: null
  })
  assert.equal(reminders.getReminder(futureImported.id)!.source, 'default')
  assert.equal(reminders.getReminder(futureImported.id)!.remindAt, '2030-09-09T14:00:00.000Z')

  const pastImported = tasks.upsertExternal({
    feedId: null,
    externalId: 'default-past',
    externalSource: 'ics-file',
    recurrenceId: null,
    externalUrl: null,
    title: 'Past imported',
    notes: '',
    dueDate: '2030-09-01',
    dueTime: '10:00',
    courseId: null
  })
  assert.equal(reminders.getReminder(pastImported.id), undefined)
})

test('AI-approved task creation receives the same default reminder', () => {
  const instance = scheduler()
  registerDefaultListeners(instance)
  const conversationId = convos.createConversation().id
  const proposal = createProposal({
    conversationId,
    actionType: 'create_task',
    fields: { title: 'AI default reminder', dueDate: '2030-09-10', dueTime: '16:00' },
    requestText: 'Add AI default reminder'
  })
  assert.equal(proposal.status, 'pending')
  assert.equal(reminders.listReminders().length, 0, 'no reminder before approval')
  const approved = approveProposal(proposal.id)
  assert.equal(approved.ok, true)
  const task = approved.task!
  const reminder = reminders.getReminder(task.id)!
  assert.equal(reminder.source, 'default')
  assert.equal(reminder.remindAt, '2030-09-10T16:00:00.000Z')
  assert.equal(tasks.getTask(task.id)!.dueTime, '16:00')
})

test('explicitly disabling a default reminder removes it without affecting other tasks', () => {
  const instance = scheduler()
  registerDefaultListeners(instance)
  const task = tasks.createTask({ title: 'Disable default', dueDate: '2030-09-11', dueTime: '09:00' })
  const other = tasks.createTask({ title: 'Keep default', dueDate: '2030-09-12', dueTime: '09:00' })
  reminders.removeReminder(task.id)
  assert.equal(reminders.getReminder(task.id), undefined)
  assert.ok(reminders.getReminder(other.id))
})
