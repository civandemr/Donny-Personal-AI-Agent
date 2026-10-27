import type { Task } from '../../shared/types'
import {
  claimReminderOccurrence,
  ensureDefaultReminderForNewTask,
  expireMissedReminders,
  listDueReminders,
  markReminderAttempt,
  MAX_REMINDER_ATTEMPTS,
  nextReminderCheckAt,
  recoverInterruptedClaims,
  refreshAllReminderSchedules,
  refreshReminderSchedule,
  snoozeReminder,
  type ReminderClaim
} from '../db/reminders'
import { getTask } from '../db/tasks'

export const REMINDER_POLL_MS = 60_000
export const REMINDER_MAX_TIMER_MS = 60_000
export const MISSED_REMINDER_GRACE_MS = 30 * 60_000
export const NOTIFICATION_RETRY_DELAYS_MS = [60_000, 5 * 60_000]

export interface ReminderNotificationInput {
  taskId: number
  title: string
  body: string
  onActivate: () => void
  onSnooze?: () => void
  onFailed: (error: string) => void
}

export interface ReminderNotifier {
  isSupported(): boolean
  supportsSnoozeAction?(): boolean
  show(input: ReminderNotificationInput): void
}

export interface ReminderSchedulerOptions {
  notifier: ReminderNotifier
  openTask: (taskId: number) => void
  now?: () => Date
  getTimeZone?: () => string
  setInterval?: (handler: () => void, timeout: number) => unknown
  clearInterval?: (handle: unknown) => void
  setTimeout?: (handler: () => void, timeout: number) => unknown
  clearTimeout?: (handle: unknown) => void
  log?: (message: string, error?: unknown) => void
}

function defaultTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

export function reminderNotificationBody(task: Task): string {
  if (!task.dueDate) return 'Task reminder'
  const [year, month, day] = task.dueDate.split('-').map(Number)
  const date = new Date(year, month - 1, day, 12, 0, 0)
  const dateLabel = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  if (!task.dueTime) return `Due ${dateLabel}`
  const [hour, minute] = task.dueTime.split(':').map(Number)
  const time = new Date(2000, 0, 1, hour, minute, 0)
  const timeLabel = time.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return `Due ${dateLabel} at ${timeLabel}`
}

export class ReminderScheduler {
  private readonly notifier: ReminderNotifier
  private readonly openTask: (taskId: number) => void
  private readonly now: () => Date
  private readonly getTimeZone: () => string
  private readonly setIntervalFn: (handler: () => void, timeout: number) => unknown
  private readonly clearIntervalFn: (handle: unknown) => void
  private readonly setTimeoutFn: (handler: () => void, timeout: number) => unknown
  private readonly clearTimeoutFn: (handle: unknown) => void
  private readonly log: (message: string, error?: unknown) => void
  private running = false
  private intervalHandle: unknown = null
  private timerHandle: unknown = null
  private lastTimeZone: string
  private lastReconcileAt: number | null = null
  private unsupportedLogged = false
  private taskChangeQueued = false

  constructor(options: ReminderSchedulerOptions) {
    this.notifier = options.notifier
    this.openTask = options.openTask
    this.now = options.now ?? (() => new Date())
    this.getTimeZone = options.getTimeZone ?? defaultTimeZone
    this.setIntervalFn = options.setInterval ?? ((handler, timeout) => setInterval(handler, timeout))
    this.clearIntervalFn = options.clearInterval ?? ((handle) => clearInterval(handle as NodeJS.Timeout))
    this.setTimeoutFn = options.setTimeout ?? ((handler, timeout) => setTimeout(handler, timeout))
    this.clearTimeoutFn = options.clearTimeout ?? ((handle) => clearTimeout(handle as NodeJS.Timeout))
    this.log = options.log ?? ((message, error) => console.warn(`[reminders] ${message}`, error ?? ''))
    this.lastTimeZone = this.getTimeZone()
  }

  start(): void {
    if (this.running) return
    this.running = true
    try {
      recoverInterruptedClaims(this.now())
    } catch (error) {
      this.log('failed to recover interrupted claims', error)
    }
    this.reconcileSafely('startup')
    this.intervalHandle = this.setIntervalFn(() => this.reconcileSafely('periodic'), REMINDER_POLL_MS)
  }

  stop(): void {
    this.running = false
    if (this.intervalHandle !== null) {
      this.clearIntervalFn(this.intervalHandle)
      this.intervalHandle = null
    }
    if (this.timerHandle !== null) {
      this.clearTimeoutFn(this.timerHandle)
      this.timerHandle = null
    }
  }

  requestReconcile(reason = 'manual'): void {
    if (!this.running) return
    this.reconcileSafely(reason)
  }

  handleTaskChange(taskId: number): void {
    try {
      const reminder = refreshReminderSchedule(taskId, {
        now: this.now(),
        timeZone: this.getTimeZone()
      })
      if (reminder) this.queueTaskReconcile('task-change')
    } catch (error) {
      this.log(`failed to refresh reminder for task ${taskId}`, error)
    }
  }

  handleTaskCreated(taskId: number): void {
    try {
      const reminder = ensureDefaultReminderForNewTask(taskId, {
        now: this.now(),
        timeZone: this.getTimeZone()
      })
      if (reminder) this.queueTaskReconcile('task-created')
    } catch (error) {
      this.log(`failed to create default reminder for task ${taskId}`, error)
    }
  }

  private queueTaskReconcile(reason: string): void {
    if (!this.running || this.taskChangeQueued) return
    this.taskChangeQueued = true
    queueMicrotask(() => {
      this.taskChangeQueued = false
      this.requestReconcile(reason)
    })
  }

  reconcile(reason = 'manual'): void {
    const now = this.now()
    const timeZone = this.getTimeZone()
    if (timeZone !== this.lastTimeZone) {
      this.lastTimeZone = timeZone
      refreshAllReminderSchedules({ now, timeZone })
    }
    if (this.lastReconcileAt !== null) {
      const drift = now.getTime() - this.lastReconcileAt
      if (drift < 0 || drift > REMINDER_POLL_MS * 2) {
        this.log(`clock adjustment detected during ${reason}`)
      }
    }
    this.lastReconcileAt = now.getTime()
    expireMissedReminders(new Date(now.getTime() - MISSED_REMINDER_GRACE_MS), now)

    if (!this.notifier.isSupported()) {
      if (!this.unsupportedLogged) {
        this.unsupportedLogged = true
        this.log('native notifications are not supported on this system')
      }
      return
    }
    this.unsupportedLogged = false

    for (const reminder of listDueReminders(now)) {
      const task = getTask(reminder.taskId)
      if (!task || task.completed) continue
      const claim = claimReminderOccurrence(reminder.taskId, { now })
      if (claim) this.deliver(claim, task)
    }

    if (this.running) this.scheduleNext()
  }

  private reconcileSafely(reason: string): void {
    try {
      this.reconcile(reason)
    } catch (error) {
      this.log(`reconciliation failed during ${reason}`, error)
    }
  }

  private snooze(taskId: number): void {
    try {
      const reminder = snoozeReminder(taskId, { now: this.now() })
      if (reminder) this.requestReconcile('snooze')
    } catch (error) {
      this.log(`failed to snooze reminder for task ${taskId}`, error)
    }
  }

  private scheduleNext(): void {
    if (this.timerHandle !== null) {
      this.clearTimeoutFn(this.timerHandle)
      this.timerHandle = null
    }
    const now = this.now()
    const nextAt = nextReminderCheckAt(now)
    if (!nextAt) return
    const delay = Math.min(
      Math.max(Date.parse(nextAt) - now.getTime(), 100),
      REMINDER_MAX_TIMER_MS
    )
    this.timerHandle = this.setTimeoutFn(() => {
      this.timerHandle = null
      this.reconcileSafely('timer')
    }, delay)
  }

  private deliver(claim: ReminderClaim, task: Task): void {
    let failureHandled = false
    const fail = (error: string): void => {
      if (failureHandled) return
      failureHandled = true
      const retryDelay = NOTIFICATION_RETRY_DELAYS_MS[claim.attemptCount - 1]
      const retryAt =
        claim.attemptCount < MAX_REMINDER_ATTEMPTS && retryDelay
          ? new Date(this.now().getTime() + retryDelay).toISOString()
          : null
      try {
        markReminderAttempt(task.id, claim.occurrenceAt, 'failed', {
          now: this.now(),
          attemptCount: claim.attemptCount,
          retryAt,
          error
        })
      } catch (markError) {
        this.log('failed to record notification failure', markError)
      }
    }

    try {
      this.notifier.show({
        taskId: task.id,
        title: task.title,
        body: reminderNotificationBody(task),
        onActivate: () => {
          try {
            this.openTask(task.id)
          } catch (error) {
            this.log('failed to open task from notification', error)
          }
        },
        onSnooze: this.notifier.supportsSnoozeAction?.()
          ? () => this.snooze(task.id)
          : undefined,
        onFailed: fail
      })
    } catch (error) {
      fail(error instanceof Error ? error.message : 'Notification failed')
      return
    }

    try {
      markReminderAttempt(task.id, claim.occurrenceAt, 'attempted', {
        now: this.now(),
        attemptCount: claim.attemptCount
      })
    } catch (error) {
      this.log('failed to record notification attempt', error)
    }
  }
}
