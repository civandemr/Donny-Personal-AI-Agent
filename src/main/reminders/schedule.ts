import type {
  ReminderMode,
  ReminderOffset,
  ReminderScheduleReason
} from '../../shared/types'

export const REMINDER_OFFSETS = [5, 15, 30, 60] as const
export const SNOOZE_MINUTES = 15

export type { ReminderMode, ReminderOffset, ReminderScheduleReason }

export interface ReminderRule {
  mode: ReminderMode
  offsetMinutes: number | null
  customTime: string | null
  enabled: boolean
}

export interface ReminderSchedule {
  remindAt: string | null
  reason: ReminderScheduleReason
}

export interface ReminderScheduleInput extends ReminderRule {
  dueDate: string | null
  dueTime: string | null
  completed?: boolean
  timeZone?: string
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

function parseTime(value: string): { hour: number; minute: number } | null {
  if (!/^\d{2}:\d{2}$/.test(value)) return null
  const [hour, minute] = value.split(':').map(Number)
  if (hour > 23 || minute > 59) return null
  return { hour, minute }
}

function zonedParts(utcMs: number, timeZone: string): {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
} {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(new Date(utcMs))
  const values: Record<string, number> = {}
  for (const part of parts) {
    if (part.type !== 'literal') values[part.type] = Number(part.value)
  }
  return {
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour,
    minute: values.minute,
    second: values.second
  }
}

function offsetAt(utcMs: number, timeZone: string): number {
  const parts = zonedParts(utcMs, timeZone)
  return (
    Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) -
    utcMs
  )
}

function matchesLocalTime(
  utcMs: number,
  expected: { year: number; month: number; day: number; hour: number; minute: number },
  timeZone: string
): boolean {
  const parts = zonedParts(utcMs, timeZone)
  return (
    parts.year === expected.year &&
    parts.month === expected.month &&
    parts.day === expected.day &&
    parts.hour === expected.hour &&
    parts.minute === expected.minute &&
    parts.second === 0
  )
}

export function localDateTimeToUtc(date: string, time: string, timeZone: string): string {
  if (!isValidDate(date)) throw new Error('dueDate is not a valid calendar date')
  const parsed = parseTime(time)
  if (!parsed) throw new Error('time must be HH:MM')
  const [year, month, day] = date.split('-').map(Number)
  const wallAsUtc = Date.UTC(year, month - 1, day, parsed.hour, parsed.minute, 0)
  const dayMs = 24 * 60 * 60 * 1000
  const before = offsetAt(wallAsUtc - dayMs, timeZone)
  const after = offsetAt(wallAsUtc + dayMs, timeZone)
  const candidates = [...new Set([wallAsUtc - before, wallAsUtc - after])]
  const expected = { year, month, day, hour: parsed.hour, minute: parsed.minute }
  const valid = candidates.filter((candidate) => matchesLocalTime(candidate, expected, timeZone))
  const instant = valid.length > 0 ? Math.min(...valid) : wallAsUtc - before
  return new Date(instant).toISOString()
}

export function normalizeReminderRule(input: {
  mode: ReminderMode
  offsetMinutes?: number | null
  customTime?: string | null
  enabled?: boolean
}): ReminderRule {
  const enabled = input.enabled ?? true

  if (input.mode === 'at_due') {
    return { mode: input.mode, offsetMinutes: null, customTime: null, enabled }
  }

  if (input.mode === 'before') {
    if (!REMINDER_OFFSETS.includes(input.offsetMinutes as ReminderOffset)) {
      throw new Error('offsetMinutes must be one of 5, 15, 30, or 60')
    }
    return {
      mode: input.mode,
      offsetMinutes: input.offsetMinutes as number,
      customTime: null,
      enabled
    }
  }

  if (input.mode === 'custom') {
    if (typeof input.customTime !== 'string' || !parseTime(input.customTime)) {
      throw new Error('customTime must be HH:MM')
    }
    return {
      mode: input.mode,
      offsetMinutes: null,
      customTime: input.customTime,
      enabled
    }
  }

  throw new Error('Unsupported reminder mode')
}

export function resolveTimeZone(timeZone?: string): string {
  return timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
}

export function computeReminderSchedule(input: ReminderScheduleInput): ReminderSchedule {
  if (!input.enabled) return { remindAt: null, reason: 'disabled' }
  if (input.completed) return { remindAt: null, reason: 'completed' }
  if (!input.dueDate) return { remindAt: null, reason: 'missing_due_date' }
  if (!isValidDate(input.dueDate)) return { remindAt: null, reason: 'invalid_due_date' }

  const timeZone = resolveTimeZone(input.timeZone)

  if (input.mode === 'custom') {
    if (!input.customTime || !parseTime(input.customTime)) {
      return { remindAt: null, reason: 'invalid_custom_time' }
    }
    return {
      remindAt: localDateTimeToUtc(input.dueDate, input.customTime, timeZone),
      reason: 'scheduled'
    }
  }

  if (!input.dueTime) return { remindAt: null, reason: 'missing_due_time' }
  if (!parseTime(input.dueTime)) return { remindAt: null, reason: 'invalid_due_time' }

  const dueAt = Date.parse(localDateTimeToUtc(input.dueDate, input.dueTime, timeZone))
  const offset = input.mode === 'before' ? input.offsetMinutes ?? 0 : 0
  return {
    remindAt: new Date(dueAt - offset * 60_000).toISOString(),
    reason: 'scheduled'
  }
}
