import type {
  ReminderDeliveryStatus,
  ReminderMode,
  ReminderOffset,
  ReminderRuleInput,
  ReminderScheduleReason,
  ReminderSource,
  Task,
  TaskReminder
} from '../../shared/types'
import {
  computeReminderSchedule,
  normalizeReminderRule,
  resolveTimeZone,
  SNOOZE_MINUTES,
  type ReminderRule
} from '../reminders/schedule'
import { getDb } from './index'
import { getPreferences } from './preferences'
import { getTask } from './tasks'

export type { ReminderDeliveryStatus, ReminderRuleInput, TaskReminder } from '../../shared/types'

export const MAX_REMINDER_ATTEMPTS = 3
export const STALE_CLAIM_MS = 5 * 60 * 1000

export interface ReminderRulePatch {
  mode?: ReminderMode
  offsetMinutes?: number | null
  customTime?: string | null
  enabled?: boolean
}

export interface ReminderScheduleOptions {
  timeZone?: string
}

export interface ReminderMutationOptions extends ReminderScheduleOptions {
  now?: Date
}

export interface ReminderAttemptOptions extends ReminderMutationOptions {
  attemptCount?: number
  retryAt?: string | null
  error?: string | null
}

export interface ReminderClaim {
  taskId: number
  occurrenceAt: string
  claimedAt: string
  attemptCount: number
}

export interface ReminderScheduleView {
  remindAt: string | null
  reason: ReminderScheduleReason
}

interface ReminderRow {
  task_id: number
  source: string
  mode: string
  offset_minutes: number | null
  custom_time: string | null
  enabled: number
  remind_at: string | null
  snoozed_until: string | null
  delivery_status: string
  delivery_for: string | null
  attempt_count: number
  next_attempt_at: string | null
  last_error: string | null
  missed_at: string | null
  claimed_at: string | null
  attempted_at: string | null
  updated_at: string
}

function assertTaskId(id: number): number {
  if (!Number.isInteger(id) || id <= 0) throw new Error('Invalid task id')
  return id
}

function mapRow(row: ReminderRow): TaskReminder {
  return {
    taskId: row.task_id,
    source: row.source as ReminderSource,
    mode: row.mode as ReminderMode,
    offsetMinutes: row.offset_minutes as ReminderOffset | null,
    customTime: row.custom_time,
    enabled: row.enabled === 1,
    remindAt: row.remind_at,
    snoozedUntil: row.snoozed_until,
    effectiveAt: row.snoozed_until ?? row.remind_at,
    deliveryStatus: row.delivery_status as ReminderDeliveryStatus,
    deliveryFor: row.delivery_for,
    attemptCount: row.attempt_count,
    nextAttemptAt: row.next_attempt_at,
    lastError: row.last_error,
    missedAt: row.missed_at,
    claimedAt: row.claimed_at,
    attemptedAt: row.attempted_at,
    updatedAt: row.updated_at
  }
}

function getRow(taskId: number): ReminderRow | undefined {
  return getDb().prepare('SELECT * FROM task_reminders WHERE task_id = ?').get(taskId) as unknown as
    | ReminderRow
    | undefined
}

function requireTask(taskId: number): Task {
  const task = getTask(taskId)
  if (!task) throw new Error(`Task ${taskId} not found`)
  return task
}

function scheduleForTask(
  task: Task,
  rule: {
    mode: ReminderMode
    offsetMinutes: number | null
    customTime: string | null
    enabled: boolean
  },
  options: ReminderScheduleOptions
): ReminderScheduleView {
  return computeReminderSchedule({
    ...rule,
    dueDate: task.dueDate,
    dueTime: task.dueTime,
    completed: task.completed,
    timeZone: resolveTimeZone(options.timeZone)
  })
}

function defaultRuleForTask(task: Task, defaultTime: string, enabled = true): ReminderRule {
  if (task.dueTime) {
    return { mode: 'at_due', offsetMinutes: null, customTime: null, enabled }
  }
  return {
    mode: 'custom',
    offsetMinutes: null,
    customTime: defaultTime,
    enabled
  }
}

function ruleForRow(row: ReminderRow, task: Task): ReminderRule {
  if (row.source === 'default') {
    return defaultRuleForTask(task, getPreferences().defaultReminderTime, row.enabled === 1)
  }
  return normalizeReminderRule({
    mode: row.mode as ReminderMode,
    offsetMinutes: row.offset_minutes,
    customTime: row.custom_time,
    enabled: row.enabled === 1
  })
}

function isoNow(options: ReminderMutationOptions): string {
  return (options.now ?? new Date()).toISOString()
}

export function getReminder(taskId: number): TaskReminder | undefined {
  const row = getRow(assertTaskId(taskId))
  return row ? mapRow(row) : undefined
}

export function listReminders(): TaskReminder[] {
  const rows = getDb()
    .prepare('SELECT * FROM task_reminders ORDER BY task_id ASC')
    .all() as unknown as ReminderRow[]
  return rows.map(mapRow)
}

export function getReminderSchedule(
  taskId: number,
  options: ReminderScheduleOptions = {}
): ReminderScheduleView | undefined {
  const reminder = getReminder(taskId)
  if (!reminder) return undefined
  const task = requireTask(taskId)
  return scheduleForTask(task, reminder, options)
}

function insertReminder(
  task: Task,
  rule: ReminderRule,
  schedule: ReminderScheduleView,
  source: ReminderSource,
  now: string
): TaskReminder {
  getDb()
    .prepare(
      `INSERT INTO task_reminders
       (task_id, source, mode, offset_minutes, custom_time, enabled, remind_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      task.id,
      source,
      rule.mode,
      rule.offsetMinutes,
      rule.customTime,
      rule.enabled ? 1 : 0,
      schedule.remindAt,
      now
    )
  return getReminder(task.id)!
}

export function createReminder(
  taskId: number,
  input: ReminderRuleInput,
  options: ReminderMutationOptions = {}
): TaskReminder {
  const id = assertTaskId(taskId)
  const task = requireTask(id)
  const rule = normalizeReminderRule(input)
  const schedule = scheduleForTask(task, rule, options)
  return insertReminder(task, rule, schedule, 'explicit', isoNow(options))
}

export function ensureDefaultReminderForNewTask(
  taskId: number,
  options: ReminderMutationOptions = {}
): TaskReminder | null {
  const id = assertTaskId(taskId)
  const task = requireTask(id)
  if (getRow(id)) return null
  const prefs = getPreferences()
  if (!prefs.remindersEnabledByDefault) return null
  const rule = defaultRuleForTask(task, prefs.defaultReminderTime)
  const schedule = scheduleForTask(task, rule, options)
  if (
    task.externalSource != null &&
    schedule.remindAt != null &&
    Date.parse(schedule.remindAt) <= (options.now ?? new Date()).getTime()
  ) {
    return null
  }
  return insertReminder(task, rule, schedule, 'default', isoNow(options))
}

export function updateReminder(
  taskId: number,
  patch: ReminderRulePatch,
  options: ReminderMutationOptions = {}
): TaskReminder {
  const id = assertTaskId(taskId)
  const current = getRow(id)
  if (!current) throw new Error(`Reminder for task ${id} not found`)
  const task = requireTask(id)
  const rule = normalizeReminderRule({
    mode: patch.mode ?? (current.mode as ReminderMode),
    offsetMinutes:
      patch.offsetMinutes !== undefined ? patch.offsetMinutes : current.offset_minutes,
    customTime: patch.customTime !== undefined ? patch.customTime : current.custom_time,
    enabled: patch.enabled !== undefined ? patch.enabled : current.enabled === 1
  })
  const schedule = scheduleForTask(task, rule, options)
  const now = isoNow(options)
  getDb()
    .prepare(
      `UPDATE task_reminders
       SET source = 'explicit', mode = ?, offset_minutes = ?, custom_time = ?, enabled = ?, remind_at = ?,
           snoozed_until = NULL, delivery_status = 'idle', delivery_for = NULL,
           attempt_count = 0, next_attempt_at = NULL, last_error = NULL, missed_at = NULL,
           claimed_at = NULL, attempted_at = NULL, updated_at = ?
       WHERE task_id = ?`
    )
    .run(
      rule.mode,
      rule.offsetMinutes,
      rule.customTime,
      rule.enabled ? 1 : 0,
      schedule.remindAt,
      now,
      id
    )
  return getReminder(id)!
}

export function removeReminder(taskId: number): boolean {
  const result = getDb()
    .prepare('DELETE FROM task_reminders WHERE task_id = ?')
    .run(assertTaskId(taskId))
  return Number(result.changes) === 1
}

export function refreshReminderSchedule(
  taskId: number,
  options: ReminderMutationOptions = {}
): TaskReminder | undefined {
  const id = assertTaskId(taskId)
  const current = getRow(id)
  if (!current) return undefined
  const task = getTask(id)
  if (!task) return undefined
  const rule = ruleForRow(current, task)
  const schedule = scheduleForTask(task, rule, options)
  const ruleChanged =
    rule.mode !== current.mode ||
    rule.offsetMinutes !== current.offset_minutes ||
    rule.customTime !== current.custom_time
  const scheduleChanged = schedule.remindAt !== current.remind_at
  if (scheduleChanged) {
    getDb()
      .prepare(
        `UPDATE task_reminders
         SET mode = ?, offset_minutes = ?, custom_time = ?, remind_at = ?,
             snoozed_until = NULL, delivery_status = 'idle',
             delivery_for = NULL, attempt_count = 0, next_attempt_at = NULL, last_error = NULL, missed_at = NULL,
             claimed_at = NULL, attempted_at = NULL, updated_at = ?
         WHERE task_id = ?`
      )
      .run(
        rule.mode,
        rule.offsetMinutes,
        rule.customTime,
        schedule.remindAt,
        isoNow(options),
        id
      )
  } else if (ruleChanged) {
    getDb()
      .prepare(
        `UPDATE task_reminders
         SET mode = ?, offset_minutes = ?, custom_time = ?, updated_at = ?
         WHERE task_id = ?`
      )
      .run(rule.mode, rule.offsetMinutes, rule.customTime, isoNow(options), id)
  }
  return getReminder(id)
}

export function applyDefaultReminderTime(
  options: ReminderMutationOptions = {}
): number {
  const now = options.now ?? new Date()
  let updated = 0
  for (const reminder of listReminders()) {
    if (reminder.source !== 'default') continue
    if (reminder.remindAt !== null) {
      if (
        reminder.missedAt ||
        reminder.deliveryStatus === 'attempted' ||
        reminder.deliveryStatus === 'claimed'
      ) {
        continue
      }
      if (!reminder.effectiveAt || Date.parse(reminder.effectiveAt) <= now.getTime()) continue
    }
    const before = [reminder.mode, reminder.offsetMinutes, reminder.customTime, reminder.remindAt]
    const after = refreshReminderSchedule(reminder.taskId, { ...options, now })
    if (
      after &&
      (after.mode !== before[0] ||
        after.offsetMinutes !== before[1] ||
        after.customTime !== before[2] ||
        after.remindAt !== before[3])
    ) {
      updated += 1
    }
  }
  return updated
}

export function snoozeReminder(
  taskId: number,
  options: ReminderMutationOptions & { minutes?: number } = {}
): TaskReminder {
  const id = assertTaskId(taskId)
  const current = getRow(id)
  if (!current) throw new Error(`Reminder for task ${id} not found`)
  if (current.enabled !== 1) throw new Error('Reminder is disabled')
  if (current.missed_at !== null) throw new Error('This reminder was missed')
  const task = requireTask(id)
  if (task.completed) throw new Error('Completed tasks cannot be snoozed')
  const effectiveAt = current.snoozed_until ?? current.remind_at
  if (!effectiveAt) throw new Error('Reminder has no scheduled time')
  const now = options.now ?? new Date()
  if (Date.parse(effectiveAt) > now.getTime()) throw new Error('Reminder is not due yet')
  const minutes = options.minutes ?? SNOOZE_MINUTES
  if (!Number.isInteger(minutes) || minutes <= 0 || minutes > 1440) {
    throw new Error('Snooze minutes must be between 1 and 1440')
  }
  const snoozedUntil = new Date(now.getTime() + minutes * 60_000).toISOString()
  getDb()
    .prepare(
      `UPDATE task_reminders
       SET snoozed_until = ?, delivery_status = 'idle', delivery_for = NULL,
           attempt_count = 0, next_attempt_at = NULL, last_error = NULL, missed_at = NULL,
           claimed_at = NULL, attempted_at = NULL, updated_at = ?
       WHERE task_id = ?`
    )
    .run(snoozedUntil, now.toISOString(), id)
  return getReminder(id)!
}

export function refreshAllReminderSchedules(
  options: ReminderMutationOptions = {}
): number {
  let refreshed = 0
  for (const reminder of listReminders()) {
    if (refreshReminderSchedule(reminder.taskId, options)) refreshed += 1
  }
  return refreshed
}

export function listDueReminders(now: Date = new Date(), limit = 100): TaskReminder[] {
  const effective = 'COALESCE(r.snoozed_until, r.remind_at)'
  const rows = getDb()
    .prepare(
      `SELECT r.*
       FROM task_reminders r
       JOIN tasks t ON t.id = r.task_id
       WHERE r.enabled = 1
         AND r.missed_at IS NULL
         AND t.completed = 0
         AND ${effective} IS NOT NULL
         AND ${effective} <= ?
         AND (
           r.delivery_status = 'idle'
           OR (
             r.delivery_status = 'failed'
             AND r.attempt_count < ?
             AND (r.next_attempt_at IS NULL OR r.next_attempt_at <= ?)
           )
         )
       ORDER BY ${effective} ASC, r.task_id ASC
       LIMIT ?`
    )
    .all(now.toISOString(), MAX_REMINDER_ATTEMPTS, now.toISOString(), limit) as unknown as ReminderRow[]
  return rows.map(mapRow)
}

export function nextReminderCheckAt(now: Date = new Date()): string | null {
  const effective = 'COALESCE(r.snoozed_until, r.remind_at)'
  const row = getDb()
    .prepare(
      `SELECT MIN(
         CASE
           WHEN r.delivery_status IN ('claimed', 'attempted') THEN NULL
           WHEN r.delivery_status = 'failed' THEN
             CASE
               WHEN r.attempt_count >= ? THEN NULL
               WHEN r.next_attempt_at IS NOT NULL AND r.next_attempt_at > ${effective}
                 THEN r.next_attempt_at
               ELSE ${effective}
             END
           ELSE ${effective}
         END
       ) AS next_at
       FROM task_reminders r
       JOIN tasks t ON t.id = r.task_id
       WHERE r.enabled = 1
         AND r.missed_at IS NULL
         AND t.completed = 0
         AND ${effective} IS NOT NULL`
    )
    .get(MAX_REMINDER_ATTEMPTS) as unknown as { next_at: string | null } | undefined
  const next = row?.next_at ?? null
  if (!next) return null
  const nextMs = Date.parse(next)
  if (!Number.isFinite(nextMs)) return null
  return nextMs >= now.getTime() ? next : now.toISOString()
}

export function recoverInterruptedClaims(
  now: Date = new Date(),
  staleMs = STALE_CLAIM_MS
): number {
  const nowIso = now.toISOString()
  const cutoff = new Date(now.getTime() - staleMs).toISOString()
  const result = getDb()
    .prepare(
      `UPDATE task_reminders
       SET delivery_status = 'failed',
           next_attempt_at = CASE WHEN attempt_count < ? THEN ? ELSE NULL END,
           last_error = COALESCE(last_error, 'Interrupted delivery attempt'),
           updated_at = ?
       WHERE delivery_status = 'claimed'
         AND claimed_at IS NOT NULL
         AND claimed_at <= ?`
    )
    .run(MAX_REMINDER_ATTEMPTS, nowIso, nowIso, cutoff)
  return Number(result.changes)
}

export function expireMissedReminders(
  cutoff: Date = new Date(Date.now() - 30 * 60 * 1000),
  now: Date = new Date()
): number {
  const effective = 'COALESCE(snoozed_until, remind_at)'
  const result = getDb()
    .prepare(
      `UPDATE task_reminders
       SET missed_at = ?, updated_at = ?
       WHERE missed_at IS NULL
         AND enabled = 1
         AND delivery_status IN ('idle', 'failed')
         AND ${effective} IS NOT NULL
         AND ${effective} < ?`
    )
    .run(now.toISOString(), now.toISOString(), cutoff.toISOString())
  return Number(result.changes)
}

export function claimReminderOccurrence(
  taskId: number,
  options: ReminderMutationOptions = {}
): ReminderClaim | null {
  const id = assertTaskId(taskId)
  const now = options.now ?? new Date()
  const nowIso = now.toISOString()
  const db = getDb()
  db.exec('BEGIN IMMEDIATE;')
  try {
    const row = db
      .prepare(
        `SELECT r.*, t.completed AS task_completed
         FROM task_reminders r
         JOIN tasks t ON t.id = r.task_id
         WHERE r.task_id = ?`
      )
      .get(id) as unknown as (ReminderRow & { task_completed: number }) | undefined
    if (!row || row.enabled !== 1 || row.task_completed === 1 || row.missed_at !== null) {
      db.exec('COMMIT;')
      return null
    }
    const occurrenceAt = row.snoozed_until ?? row.remind_at
    if (!occurrenceAt || !Number.isFinite(Date.parse(occurrenceAt))) {
      db.exec('COMMIT;')
      return null
    }
    if (Date.parse(occurrenceAt) > now.getTime()) {
      db.exec('COMMIT;')
      return null
    }
    if (row.delivery_for === occurrenceAt) {
      if (row.delivery_status === 'claimed' || row.delivery_status === 'attempted') {
        db.exec('COMMIT;')
        return null
      }
      if (row.delivery_status === 'failed') {
        if (row.attempt_count >= MAX_REMINDER_ATTEMPTS) {
          db.exec('COMMIT;')
          return null
        }
        if (row.next_attempt_at && Date.parse(row.next_attempt_at) > now.getTime()) {
          db.exec('COMMIT;')
          return null
        }
      }
    }
    const attemptCount = row.attempt_count + 1
    const result = db
      .prepare(
        `UPDATE task_reminders
         SET delivery_status = 'claimed', delivery_for = ?, claimed_at = ?,
             attempt_count = attempt_count + 1, next_attempt_at = NULL,
             last_error = NULL, attempted_at = NULL, updated_at = ?
         WHERE task_id = ?
           AND (
             delivery_for IS NULL OR delivery_for <> ? OR delivery_status = 'idle'
             OR (
               delivery_status = 'failed'
               AND attempt_count < ?
               AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
             )
           )`
      )
      .run(
        occurrenceAt,
        nowIso,
        nowIso,
        id,
        occurrenceAt,
        MAX_REMINDER_ATTEMPTS,
        nowIso
      )
    if (Number(result.changes) !== 1) {
      db.exec('COMMIT;')
      return null
    }
    db.exec('COMMIT;')
    return { taskId: id, occurrenceAt, claimedAt: nowIso, attemptCount }
  } catch (error) {
    db.exec('ROLLBACK;')
    throw error
  }
}

export function markReminderAttempt(
  taskId: number,
  occurrenceAt: string,
  status: Extract<ReminderDeliveryStatus, 'attempted' | 'failed'>,
  options: ReminderAttemptOptions = {}
): boolean {
  if (status !== 'attempted' && status !== 'failed') {
    throw new Error('Attempt status must be attempted or failed')
  }
  if (!Number.isFinite(Date.parse(occurrenceAt))) {
    throw new Error('Invalid occurrence timestamp')
  }
  if (options.retryAt != null && !Number.isFinite(Date.parse(options.retryAt))) {
    throw new Error('Invalid retry timestamp')
  }
  const now = isoNow(options)
  const conditions =
    status === 'attempted'
      ? "delivery_status = 'claimed'"
      : "delivery_status IN ('claimed', 'attempted')"
  const attemptCondition = options.attemptCount !== undefined ? ' AND attempt_count = ?' : ''
  const params: (string | number | null)[] = [
    status,
    now,
    status === 'failed' ? options.retryAt ?? null : null,
    status === 'failed' ? options.error ?? 'Notification failed' : null,
    now,
    assertTaskId(taskId),
    occurrenceAt
  ]
  if (options.attemptCount !== undefined) params.push(options.attemptCount)
  const result = getDb()
    .prepare(
      `UPDATE task_reminders
       SET delivery_status = ?, attempted_at = ?, next_attempt_at = ?, last_error = ?, updated_at = ?
       WHERE task_id = ? AND delivery_for = ? AND ${conditions}${attemptCondition}`
    )
    .run(...params)
  return Number(result.changes) === 1
}
