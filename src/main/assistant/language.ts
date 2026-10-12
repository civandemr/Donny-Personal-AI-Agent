import type { UserProfile } from '../../shared/types'

/**
 * Response-language resolution from the saved profile and the latest user
 * message. Pure and deterministic so it can be unit-tested.
 *
 * Policy:
 *  - an explicit request to speak a language overrides the saved preference
 *  - otherwise "en"/"tr" profile preferences win
 *  - "auto" follows the language the user is writing in
 */

export type ResponseLanguage = 'en' | 'tr'

function normalize(text: string): string {
  return (text ?? '').normalize('NFKC').toLowerCase().replace(/\u0307/g, '')
}

const TURKISH_WORDS =
  /\b(?:merhaba|nasilsin|nasılsın|tesekkur|teşekkür|tesekkurler|teşekkürler|lutfen|lütfen|bugun|bugün|yarin|yarın|icin|için|gunaydin|günaydın|selam|evet|hayir|hayır|nasil|nasıl|neden|kadar|degil|değil|sagol|sağol)\b/

/** Coarse detection from the user's own text (diacritics + common Turkish words). */
export function detectUserLanguage(text: string): ResponseLanguage {
  const t = normalize(text)
  return /[çğıöşü]/u.test(t) || TURKISH_WORDS.test(t) ? 'tr' : 'en'
}

const ENGLISH = /\b(?:english|ingilizce)\b/
const TURKISH = /\b(?:turkish|turkce|türkçe)\b/
const COMM_VERB = /\b(?:speak|reply|respond|answer|write|talk|in|please|konus|cevap|yanit|yaz)\b/

/**
 * Detect an explicit request to speak a specific language. Conservative: only
 * fires for a single language name, and only when paired with a communication
 * verb or in a very short message.
 */
export function explicitLanguageRequest(text: string): ResponseLanguage | null {
  const t = normalize(text)
  const wantsEn = ENGLISH.test(t)
  const wantsTr = TURKISH.test(t)
  if (wantsEn === wantsTr) return null // neither, or both → do not guess
  const short = t.trim().split(/\s+/).filter(Boolean).length <= 5
  if (!COMM_VERB.test(t) && !short) return null
  return wantsEn ? 'en' : 'tr'
}

export function resolveResponseLanguage(
  profile: Pick<UserProfile, 'preferredLanguage'>,
  text: string,
  modelLanguage?: ResponseLanguage
): ResponseLanguage {
  const explicit = explicitLanguageRequest(text)
  if (explicit) return explicit
  if (profile.preferredLanguage !== 'auto') return profile.preferredLanguage
  return modelLanguage ?? detectUserLanguage(text)
}

export function languageName(language: ResponseLanguage): string {
  return language === 'tr' ? 'Turkish' : 'English'
}

/** Instruction appended to the reply-phase prompt. Sends only language, no personal details. */
export function languageInstruction(
  profile: Pick<UserProfile, 'preferredLanguage'>,
  text: string
): string {
  const explicit = explicitLanguageRequest(text)
  if (explicit) return `The user explicitly asked to speak ${languageName(explicit)}; respond in ${languageName(explicit)}.`
  if (profile.preferredLanguage !== 'auto') {
    return `The user's saved language preference is ${languageName(profile.preferredLanguage)}; respond in ${languageName(profile.preferredLanguage)} unless they explicitly ask for another language.`
  }
  return `Match the user's language (their latest message looks like ${languageName(detectUserLanguage(text))}).`
}
