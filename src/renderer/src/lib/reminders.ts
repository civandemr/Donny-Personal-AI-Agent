import type { ReminderRuleInput, TaskReminder } from '@shared/types'

export type ReminderChoice = 'off' | 'at_due' | '5' | '15' | '30' | '60' | 'custom'

const REMINDER_OFFSETS: ReminderChoice[] = ['5', '15', '30', '60']

export function reminderChoiceFrom(reminder: TaskReminder | null | undefined): ReminderChoice {
  if (!reminder || !reminder.enabled) return 'off'
  if (reminder.mode === 'at_due') return 'at_due'
  if (reminder.mode === 'custom') return 'custom'
  const value = String(reminder.offsetMinutes ?? '')
  return REMINDER_OFFSETS.includes(value as ReminderChoice) ? (value as ReminderChoice) : 'off'
}

export function reminderRuleFrom(
  choice: ReminderChoice,
  customTime: string
): ReminderRuleInput | null {
  if (choice === 'off') return null
  if (choice === 'at_due') return { mode: 'at_due' }
  if (choice === 'custom') return { mode: 'custom', customTime }
  return { mode: 'before', offsetMinutes: Number(choice) }
}

export function reminderExplanation(
  choice: ReminderChoice,
  dueDate: string | null,
  dueTime: string | null,
  customTime: string
): string | null {
  if (choice === 'off') return null
  if (!dueDate) return 'No due date yet — this reminder is saved and will schedule once a date is added.'
  if (choice === 'custom' && !customTime) return 'Choose a reminder time.'
  if (choice !== 'custom' && !dueTime) {
    return 'Add a due time, or choose Custom reminder time to notify on the due date.'
  }
  return null
}

export function reminderIsDue(
  reminder: TaskReminder | null | undefined,
  now = Date.now()
): boolean {
  if (!reminder || !reminder.enabled || reminder.missedAt || !reminder.effectiveAt) return false
  const dueAt = Date.parse(reminder.effectiveAt)
  return Number.isFinite(dueAt) && dueAt <= now
}
