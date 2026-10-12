import type { PreferredLanguage, UserProfile, TimezoneMode } from '../../shared/types'
import { getDb } from './index'

/**
 * Local, single-user profile. One row (id = 1).
 *
 * PRIVACY: stored locally only, never logged, never synced. The profile is
 * never auto-populated from the OS, computer name, email or conversations. An
 * empty profile is valid. All writes go through `updateProfile`, which validates
 * every field in the trusted main process and rejects unknown keys.
 */

export const MAX_DISPLAY_NAME = 80
export const MAX_UNIVERSITY = 120
export const MAX_TIMEZONE = 64

export const PREFERRED_LANGUAGES: readonly PreferredLanguage[] = ['auto', 'en', 'tr']
export const TIMEZONE_MODES: readonly TimezoneMode[] = ['system', 'manual']

export const DEFAULT_PROFILE: UserProfile = {
  displayName: '',
  preferredLanguage: 'auto',
  university: '',
  timezoneMode: 'system',
  manualTimezone: null
}

interface ProfileRow {
  display_name: string
  preferred_language: string
  university: string
  timezone_mode: string
  manual_timezone: string | null
}

export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const tz = value.trim()
  if (!tz || tz.length > MAX_TIMEZONE) return false
  try {
    // Intl throws RangeError for unknown IANA identifiers.
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

export function systemTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

function coerceString(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  return value.trim().slice(0, max)
}

function normalizeRow(row: ProfileRow): UserProfile {
  const preferredLanguage = PREFERRED_LANGUAGES.includes(row.preferred_language as PreferredLanguage)
    ? (row.preferred_language as PreferredLanguage)
    : 'auto'
  const timezoneMode = TIMEZONE_MODES.includes(row.timezone_mode as TimezoneMode)
    ? (row.timezone_mode as TimezoneMode)
    : 'system'
  const manualTimezone =
    timezoneMode === 'manual' && isValidTimeZone(row.manual_timezone) ? row.manual_timezone!.trim() : null
  return {
    displayName: coerceString(row.display_name, MAX_DISPLAY_NAME),
    preferredLanguage,
    university: coerceString(row.university, MAX_UNIVERSITY),
    timezoneMode: manualTimezone ? 'manual' : 'system',
    manualTimezone
  }
}

export function getProfile(): UserProfile {
  const row = getDb()
    .prepare('SELECT display_name, preferred_language, university, timezone_mode, manual_timezone FROM user_profile WHERE id = 1')
    .get() as unknown as ProfileRow | undefined
  return row ? normalizeRow(row) : { ...DEFAULT_PROFILE }
}

function validateString(value: unknown, max: number, field: string): string {
  if (typeof value !== 'string') throw new Error(`${field} must be a string`)
  const trimmed = value.trim()
  if (trimmed.length > max) throw new Error(`${field} is too long (max ${max})`)
  return trimmed
}

/** Validate the merged profile and persist it. Rejects unknown keys. */
export function updateProfile(patch: unknown): UserProfile {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new Error('Invalid profile update')
  }
  const input = patch as Record<string, unknown>
  const allowed = ['displayName', 'preferredLanguage', 'university', 'timezoneMode', 'manualTimezone']
  for (const key of Object.keys(input)) {
    if (!allowed.includes(key)) throw new Error(`Unsupported profile field: ${key}`)
  }

  const current = getProfile()
  const next: UserProfile = { ...current }

  if (input.displayName !== undefined) next.displayName = validateString(input.displayName, MAX_DISPLAY_NAME, 'displayName')
  if (input.university !== undefined) next.university = validateString(input.university, MAX_UNIVERSITY, 'university')
  if (input.preferredLanguage !== undefined) {
    if (!PREFERRED_LANGUAGES.includes(input.preferredLanguage as PreferredLanguage)) {
      throw new Error('Invalid preferredLanguage')
    }
    next.preferredLanguage = input.preferredLanguage as PreferredLanguage
  }
  if (input.timezoneMode !== undefined) {
    if (!TIMEZONE_MODES.includes(input.timezoneMode as TimezoneMode)) throw new Error('Invalid timezoneMode')
    next.timezoneMode = input.timezoneMode as TimezoneMode
  }
  if (input.manualTimezone !== undefined) {
    if (input.manualTimezone === null || input.manualTimezone === '') {
      next.manualTimezone = null
    } else {
      if (!isValidTimeZone(input.manualTimezone)) throw new Error('Invalid timezone identifier')
      next.manualTimezone = input.manualTimezone.trim()
    }
  }

  // Keep mode and value consistent.
  if (next.timezoneMode === 'system') next.manualTimezone = null
  if (next.timezoneMode === 'manual' && !next.manualTimezone) {
    throw new Error('A manual timezone is required when timezone mode is manual')
  }

  writeProfile(next)
  return next
}

export function clearProfile(): UserProfile {
  const cleared: UserProfile = { ...DEFAULT_PROFILE }
  writeProfile(cleared)
  return cleared
}

function writeProfile(profile: UserProfile): void {
  getDb()
    .prepare(
      `INSERT INTO user_profile (id, display_name, preferred_language, university, timezone_mode, manual_timezone, updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         display_name = excluded.display_name,
         preferred_language = excluded.preferred_language,
         university = excluded.university,
         timezone_mode = excluded.timezone_mode,
         manual_timezone = excluded.manual_timezone,
         updated_at = excluded.updated_at`
    )
    .run(
      profile.displayName,
      profile.preferredLanguage,
      profile.university,
      profile.timezoneMode,
      profile.manualTimezone,
      new Date().toISOString()
    )
}

/** Effective timezone: the manual IANA zone, or the current system zone. */
export function getEffectiveTimezone(profile: UserProfile = getProfile()): string {
  if (profile.timezoneMode === 'manual' && isValidTimeZone(profile.manualTimezone)) {
    return profile.manualTimezone!
  }
  return systemTimeZone()
}

/** True when the profile holds any user-provided detail. */
export function isProfileConfigured(profile: UserProfile = getProfile()): boolean {
  return (
    profile.displayName !== '' ||
    profile.university !== '' ||
    profile.preferredLanguage !== 'auto' ||
    profile.timezoneMode !== 'system'
  )
}

/** YYYY-MM-DD for the given instant in the given IANA timezone. */
export function localDateInTimezone(timeZone: string, at: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(at)
  const get = (t: string): string => parts.find((p) => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}
