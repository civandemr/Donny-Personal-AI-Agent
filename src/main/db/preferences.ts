import type { Preferences, TermSettings, WindowBounds } from '../../shared/types'
import { getDb } from './index'

export function getRawPref(key: string): string | null {
  const row = getDb().prepare('SELECT value FROM preferences WHERE key = ?').get(key) as unknown as
    | { value: string }
    | undefined
  return row ? row.value : null
}

export function setRawPref(key: string, value: string): void {
  getDb()
    .prepare(
      'INSERT INTO preferences (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    )
    .run(key, value)
}

export const DEFAULT_BRIGHTSPACE_HOME = 'https://brightspace.binghamton.edu/'
export const DEFAULT_REMINDER_TIME = '09:00'

function isValidTime(value: string): boolean {
  if (!/^\d{2}:\d{2}$/.test(value)) return false
  const [hour, minute] = value.split(':').map(Number)
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59
}

export function getPreferences(): Preferences {
  const storedReminderTime = getRawPref('defaultReminderTime')
  return {
    alwaysOnTop: getRawPref('alwaysOnTop') === 'true',
    launchAtLogin: getRawPref('launchAtLogin') === 'true',
    accent: getRawPref('accent') ?? '#9a79f2',
    brightspaceHomeUrl: getRawPref('brightspaceHomeUrl') ?? DEFAULT_BRIGHTSPACE_HOME,
    remindersEnabledByDefault: getRawPref('remindersEnabledByDefault') !== 'false',
    defaultReminderTime:
      storedReminderTime && isValidTime(storedReminderTime)
        ? storedReminderTime
        : DEFAULT_REMINDER_TIME
  }
}

export function setPreferences(patch: Partial<Preferences>): Preferences {
  if (patch.alwaysOnTop !== undefined) setRawPref('alwaysOnTop', String(patch.alwaysOnTop))
  if (patch.launchAtLogin !== undefined) setRawPref('launchAtLogin', String(patch.launchAtLogin))
  if (patch.accent !== undefined) setRawPref('accent', patch.accent)
  if (patch.brightspaceHomeUrl !== undefined) setRawPref('brightspaceHomeUrl', patch.brightspaceHomeUrl)
  if (patch.remindersEnabledByDefault !== undefined) {
    if (typeof patch.remindersEnabledByDefault !== 'boolean') {
      throw new Error('remindersEnabledByDefault must be a boolean')
    }
    setRawPref('remindersEnabledByDefault', String(patch.remindersEnabledByDefault))
  }
  if (patch.defaultReminderTime !== undefined) {
    if (!isValidTime(patch.defaultReminderTime)) throw new Error('defaultReminderTime must be HH:MM')
    setRawPref('defaultReminderTime', patch.defaultReminderTime)
  }
  return getPreferences()
}

export function getWindowBounds(): WindowBounds | null {
  const raw = getRawPref('windowBounds')
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as WindowBounds
    if (
      typeof parsed.x === 'number' &&
      typeof parsed.y === 'number' &&
      typeof parsed.width === 'number' &&
      typeof parsed.height === 'number'
    ) {
      return parsed
    }
    return null
  } catch {
    return null
  }
}

export function setWindowBounds(bounds: WindowBounds): void {
  setRawPref('windowBounds', JSON.stringify(bounds))
}

const DEFAULT_TERM: TermSettings = {
  label: 'Fall 2026',
  start: '2026-08-18',
  end: '2026-12-08'
}

export function getTerm(): TermSettings {
  return {
    label: getRawPref('termLabel') ?? DEFAULT_TERM.label,
    start: getRawPref('termStart') ?? DEFAULT_TERM.start,
    end: getRawPref('termEnd') ?? DEFAULT_TERM.end
  }
}

export function setTerm(term: TermSettings): TermSettings {
  setRawPref('termLabel', term.label)
  setRawPref('termStart', term.start)
  setRawPref('termEnd', term.end)
  return getTerm()
}
