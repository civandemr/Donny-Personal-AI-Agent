import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { setupDb } from './helpers'
import { getDb, initDatabase } from '../src/main/db'
import {
  DEFAULT_PROFILE,
  clearProfile,
  getEffectiveTimezone,
  getProfile,
  isValidTimeZone,
  localDateInTimezone,
  systemTimeZone,
  updateProfile
} from '../src/main/db/profile'
import { executeTool, TOOL_DEFINITIONS } from '../src/main/assistant/tools'
import {
  detectUserLanguage,
  explicitLanguageRequest,
  languageInstruction,
  resolveResponseLanguage
} from '../src/main/assistant/language'

let ctx: ReturnType<typeof setupDb>
beforeEach(() => { ctx = setupDb() })
afterEach(() => { getDb().close(); ctx.cleanup() })

test('a fresh profile is empty and valid', () => {
  const p = getProfile()
  assert.deepEqual(p, DEFAULT_PROFILE)
  assert.equal(p.displayName, '')
  assert.equal(p.preferredLanguage, 'auto')
  assert.equal(p.university, '')
  assert.equal(p.timezoneMode, 'system')
  assert.equal(p.manualTimezone, null)
})

test('saving and loading a profile', () => {
  const saved = updateProfile({
    displayName: 'Civan',
    preferredLanguage: 'en',
    university: 'Binghamton University',
    timezoneMode: 'manual',
    manualTimezone: 'America/New_York'
  })
  assert.equal(saved.displayName, 'Civan')
  assert.equal(saved.manualTimezone, 'America/New_York')
  assert.deepEqual(getProfile(), saved)
})

test('editing existing values replaces only provided fields', () => {
  updateProfile({ displayName: 'A', university: 'U', preferredLanguage: 'tr' })
  const edited = updateProfile({ displayName: 'B' })
  assert.equal(edited.displayName, 'B')
  assert.equal(edited.university, 'U')
  assert.equal(edited.preferredLanguage, 'tr')
})

test('clearing a profile returns defaults without inventing data', () => {
  updateProfile({ displayName: 'Civan', university: 'Binghamton' })
  const cleared = clearProfile()
  assert.deepEqual(cleared, DEFAULT_PROFILE)
  assert.deepEqual(getProfile(), DEFAULT_PROFILE)
})

test('profile persists across a database restart', () => {
  updateProfile({ displayName: 'Persisted', preferredLanguage: 'tr' })
  getDb().close()
  initDatabase(ctx.dir)
  const p = getProfile()
  assert.equal(p.displayName, 'Persisted')
  assert.equal(p.preferredLanguage, 'tr')
})

test('invalid preferredLanguage values are rejected', () => {
  assert.throws(() => updateProfile({ preferredLanguage: 'fr' as never }), /preferredLanguage/i)
  assert.equal(getProfile().preferredLanguage, 'auto')
})

test('invalid timezone identifiers are rejected', () => {
  assert.throws(() => updateProfile({ timezoneMode: 'manual', manualTimezone: 'Mars/Olympus' }), /timezone/i)
  assert.throws(() => updateProfile({ timezoneMode: 'manual', manualTimezone: 'not a zone' }), /timezone/i)
  assert.equal(isValidTimeZone('America/New_York'), true)
  assert.equal(isValidTimeZone('UTC'), true)
  assert.equal(isValidTimeZone('Nope/Nowhere'), false)
  assert.equal(isValidTimeZone(''), false)
})

test('manual mode requires a valid timezone; system mode clears it', () => {
  assert.throws(() => updateProfile({ timezoneMode: 'manual' }), /manual timezone/i)
  updateProfile({ timezoneMode: 'manual', manualTimezone: 'Europe/Istanbul' })
  const back = updateProfile({ timezoneMode: 'system' })
  assert.equal(back.manualTimezone, null)
})

test('unknown profile fields are rejected', () => {
  assert.throws(() => updateProfile({ admin: true } as never), /Unsupported profile field/i)
  assert.throws(() => updateProfile({ displayName: 'x', secret: 'y' } as never), /Unsupported profile field/i)
})

test('oversized strings are rejected', () => {
  assert.throws(() => updateProfile({ displayName: 'a'.repeat(81) }), /too long/i)
  assert.throws(() => updateProfile({ university: 'a'.repeat(121) }), /too long/i)
})

test('engine fields never include undefined/empty details in tool output', () => {
  updateProfile({ displayName: 'Civan', preferredLanguage: 'en', timezoneMode: 'manual', manualTimezone: 'America/New_York' })
  const result = executeTool('get_user_profile', {})
  assert.equal(result.ok, true)
  const data = result.data as Record<string, unknown>
  assert.equal(data.displayName, 'Civan')
  assert.equal(data.preferredLanguage, 'en')
  assert.equal(data.effectiveTimezone, 'America/New_York')
  assert.equal('university' in data, false, 'empty university must be omitted')
  assert.equal(JSON.stringify(data).includes('null'), false)

  clearProfile()
  const empty = executeTool('get_user_profile', {}).data as Record<string, unknown>
  assert.equal(empty.configured, false)
  assert.equal('displayName' in empty, false)
  assert.equal('university' in empty, false)
  assert.equal(empty.effectiveTimezone, systemTimeZone())
})

test('the AI cannot invoke profile writes and the profile tool is read-only', () => {
  assert.equal(executeTool('profile:update', { displayName: 'x' }).ok, false)
  assert.equal(executeTool('profile:clear', {}).ok, false)
  const names = TOOL_DEFINITIONS.map((t) => t.name)
  assert.equal(names.includes('profile:update'), false)
  assert.equal(TOOL_DEFINITIONS.find((t) => t.name === 'get_user_profile')!.requiresApproval, false)
})

test('system vs manual timezone resolution', () => {
  assert.equal(getEffectiveTimezone(DEFAULT_PROFILE), systemTimeZone())
  assert.equal(
    getEffectiveTimezone({ ...DEFAULT_PROFILE, timezoneMode: 'manual', manualTimezone: 'Asia/Tokyo' }),
    'Asia/Tokyo'
  )
})

test('timezone is respected across DST boundaries', () => {
  const ny = 'America/New_York'
  // EST (UTC-5) in January, EDT (UTC-4) in July.
  assert.equal(localDateInTimezone(ny, new Date('2030-01-01T04:30:00Z')), '2029-12-31')
  assert.equal(localDateInTimezone(ny, new Date('2030-01-01T05:30:00Z')), '2030-01-01')
  assert.equal(localDateInTimezone(ny, new Date('2030-07-01T03:30:00Z')), '2030-06-30')
  assert.equal(localDateInTimezone(ny, new Date('2030-07-01T04:30:00Z')), '2030-07-01')
  assert.equal(localDateInTimezone('UTC', new Date('2030-01-01T05:30:00Z')), '2030-01-01')
})

test('language detection and profile preference resolution', () => {
  assert.equal(detectUserLanguage('Hello there'), 'en')
  assert.equal(detectUserLanguage('Merhaba, nasılsın?'), 'tr')
  assert.equal(resolveResponseLanguage({ preferredLanguage: 'en' }, 'merhaba'), 'en')
  assert.equal(resolveResponseLanguage({ preferredLanguage: 'tr' }, 'hello'), 'tr')
  assert.equal(resolveResponseLanguage({ preferredLanguage: 'auto' }, 'merhaba'), 'tr')
  assert.equal(resolveResponseLanguage({ preferredLanguage: 'auto' }, 'hello', 'tr'), 'tr')
})

test('explicit language requests override the saved preference', () => {
  assert.equal(explicitLanguageRequest('please reply in English'), 'en')
  assert.equal(explicitLanguageRequest('Türkçe konuş'), 'tr')
  assert.equal(explicitLanguageRequest('Hello, how are you?'), null)
  assert.equal(resolveResponseLanguage({ preferredLanguage: 'tr' }, 'please answer in English'), 'en')
  assert.equal(resolveResponseLanguage({ preferredLanguage: 'en' }, 'Türkçe cevap ver'), 'tr')
  assert.match(languageInstruction({ preferredLanguage: 'en' }, 'merhaba'), /saved language preference is English/i)
  assert.match(languageInstruction({ preferredLanguage: 'auto' }, 'merhaba'), /Match the user's language/i)
})

test('separate databases keep separate profiles (dev/prod isolation)', () => {
  updateProfile({ displayName: 'InFirstDatabase' })
  const second = setupDb()
  try {
    assert.deepEqual(getProfile(), DEFAULT_PROFILE, 'a second database must not see the first profile')
  } finally {
    getDb().close()
    second.cleanup()
    initDatabase(ctx.dir)
  }
})

test('existing AI action tools remain intact', () => {
  const names = TOOL_DEFINITIONS.map((t) => t.name)
  for (const n of ['propose_create_task', 'propose_update_task', 'propose_complete_task']) {
    assert.ok(names.includes(n))
    assert.equal(TOOL_DEFINITIONS.find((t) => t.name === n)!.requiresApproval, true)
  }
})
