/**
 * Legacy explicit-command helpers for non-chat callers.
 * Chat authorization uses actionDialogue.ts and scoped permits, not these heuristics.
 *
 * These conservative helpers remain for direct internal proposal callers and
 * the explicit duplicate exception. Open-ended conversational requests use
 * isolated semantic interpretation; database writes still require card approval.
 *
 * Policy:
 *  - greetings / acknowledgements / thanks            -> never actionable
 *  - negated instructions ("do not create ...")       -> never actionable
 *  - quoted text is treated as data, not an instruction
 *  - an explicit action verb is required to authorize a proposal
 *  - explicit duplicate intent is a distinct, narrow signal
 */

const ACK_WORDS = new Set([
  // English
  'thanks', 'thank', 'thankyou', 'ty', 'thx', 'cheers', 'ok', 'okay', 'okey', 'k',
  'cool', 'great', 'perfect', 'nice', 'awesome', 'sweet', 'got', 'gotcha', 'sure',
  'yes', 'yep', 'yeah', 'yup', 'no', 'nope', 'nothing', 'np', 'welcome',
  'hello', 'hi', 'hey', 'yo', 'morning', 'afternoon', 'evening', 'good', 'how',
  'are', 'you', 'donny', 'please', 'pls', 'done', 'understood',
  // Turkish
  'teşekkürler', 'teşekkür', 'tesekkurler', 'tesekkur', 'sağol', 'sağolun', 'sagol',
  'tamam', 'tamamdır', 'peki', 'harika', 'süper', 'super', 'mükemmel', 'mukemmel',
  'güzel', 'guzel', 'evet', 'hayır', 'hayir', 'merhaba', 'selam', 'günaydın',
  'gunaydin', 'iyi', 'akşamlar', 'aksamlar', 'geceler', 'kolay', 'gelsin'
])

// An explicit action verb is the only positive authorization signal.
const ACTION_VERBS = new Set([
  // English
  'add', 'create', 'make', 'set', 'remind', 'remember', 'move', 'change', 'update',
  'edit', 'reschedule', 'postpone', 'delay', 'push', 'shift', 'snooze', 'bring',
  'mark', 'schedule', 'plan', 'put', 'book', 'assign', 'delete', 'remove', 'cancel',
  'clear', 'complete', 'finish', 'reopen', 'uncomplete', 'submit', 'start', 'begin',
  'archive', 'organize', 'organise', 'prioritize', 'prioritise', 'jot',
  // Turkish (base and common conjugated/imperative forms)
  'ekle', 'ekler', 'ekleyin', 'ekleyebilir', 'oluştur', 'olustur', 'oluşturur',
  'olusturur', 'yap', 'hatırlat', 'hatirlat', 'taşı', 'tasi', 'değiştir', 'degistir',
  'güncelle', 'guncelle', 'düzenle', 'duzenle', 'tamamla', 'tamamlar', 'bitir',
  'aç', 'ac', 'planla', 'koy', 'kaydet', 'sil', 'kaldır', 'kaldir', 'iptal',
  'ertele', 'geciktir', 'gir', 'yaz'
])

// Narrow, explicit duplicate/recurring signals — NOT generic words like "one".
const DUPLICATE_WORDS = new Set([
  'another', 'duplicate', 'duplicated', 'duplicates', 'duplicating',
  'recurring', 'recur', 'repeat', 'repeats', 'repeated', 'again',
  'extra', 'additional', 'second', 'third', 'multiple', 'copy',
  // Turkish
  'tekrar', 'yine', 'ikinci', 'üçüncü', 'ucuncu', 'kopya', 'fazladan'
])

const DUPLICATE_PHRASES = /\b(one more|another one|yet another|bir tane daha|bir adet daha)\b/i

const NEGATION_RE = new RegExp(
  [
    String.raw`\b(?:do not|don'?t|does not|doesn'?t|did not|didn'?t|will not|won'?t|would not|wouldn'?t|cannot|can'?t|never)\b`,
    String.raw`\bnot\s+(?:add|create|make|change|update|edit|delete|remove|complete|finish|move|set|schedule|remind|mark|put|plan|assign|cancel|clear|reopen|submit)\b`,
    String.raw`\b(?:yapma|yapmayın|yapmayin|ekleme|eklemeyin|oluşturma|olusturma|kaldırma|kaldirma|silme|değiştirme|degistirme|güncelleme|guncelleme|tamamlamayın|tamamlamayin|dokunma|unutma)\b`,
    String.raw`\b(?:değil|degil)\b`
  ].join('|'),
  'i'
)

/** Remove quoted spans so quoted text is treated as data, not an instruction. */
function stripQuoted(text: string): string {
  return text
    .replace(/"[^"]*"/g, ' ')
    .replace(/“[^”]*”/g, ' ')
    .replace(/‘[^’]*’/g, ' ')
    .replace(/«[^»]*»/g, ' ')
    .replace(/(?<![\p{L}\p{N}])'[^']*'(?![\p{L}\p{N}])/gu, ' ')
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
}

/**
 * True when the latest user message is a real request to change tasks.
 *
 * Requires an explicit, non-negated action verb in the user's own message.
 * Greetings, thanks, negated instructions, questions and unrelated statements —
 * including anything that merely quotes or summarizes external content — return
 * false.
 */
export function hasActionIntent(text: string): boolean {
  const trimmed = (text ?? '').trim()
  if (!trimmed) return false

  const cleaned = stripQuoted(trimmed)
  const tokens = tokenize(cleaned)
  if (tokens.length === 0) return false

  if (tokens.every((t) => ACK_WORDS.has(t))) return false
  if (NEGATION_RE.test(cleaned)) return false

  return tokens.some((t) => ACTION_VERBS.has(t))
}

/** True when the user explicitly asked for a duplicate/recurring task. */
export function hasExplicitDuplicateIntent(text: string): boolean {
  const trimmed = (text ?? '').trim()
  if (!trimmed) return false
  const cleaned = stripQuoted(trimmed)
  if (DUPLICATE_PHRASES.test(cleaned)) return true
  return tokenize(cleaned).some((t) => DUPLICATE_WORDS.has(t))
}
