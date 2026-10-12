import { safeStorage } from 'electron'
import type { AIConfigPatch, AIConfigState } from '../../shared/types'
import { getDb } from '../db'

export interface AIConfigRow {
  apiKeyEnc: string
  model: string
  enabled: boolean
  consent: boolean
  maxOutputTokens: number
  monthlyBudgetUsd: number
  priceInPerMTok: number
  priceOutPerMTok: number
}

const DEFAULT_MODEL = 'deepseek-flash'

interface RawRow {
  api_key_enc: string
  model: string
  enabled: number
  consent: number
  max_output_tokens: number
  monthly_budget_usd: number
  price_in_per_mtok: number
  price_out_per_mtok: number
}

function readRow(): RawRow {
  const row = getDb()
    .prepare('SELECT * FROM ai_config WHERE id = 1')
    .get() as unknown as RawRow | undefined
  return (
    row ?? {
      api_key_enc: '',
      model: DEFAULT_MODEL,
      enabled: 0,
      consent: 0,
      max_output_tokens: 1024,
      monthly_budget_usd: 0,
      price_in_per_mtok: 0.28,
      price_out_per_mtok: 1.1
    }
  )
}

export function getAIConfigRow(): AIConfigRow {
  const r = readRow()
  return {
    apiKeyEnc: r.api_key_enc,
    model: r.model || DEFAULT_MODEL,
    enabled: r.enabled === 1,
    consent: r.consent === 1,
    maxOutputTokens: r.max_output_tokens,
    monthlyBudgetUsd: r.monthly_budget_usd,
    priceInPerMTok: r.price_in_per_mtok,
    priceOutPerMTok: r.price_out_per_mtok
  }
}

export function getAIConfigState(): AIConfigState {
  const r = getAIConfigRow()
  return {
    configured: r.apiKeyEnc !== '',
    enabled: r.enabled,
    consent: r.consent,
    model: r.model,
    maxOutputTokens: r.maxOutputTokens,
    monthlyBudgetUsd: r.monthlyBudgetUsd,
    priceInPerMTok: r.priceInPerMTok,
    priceOutPerMTok: r.priceOutPerMTok
  }
}

function encrypt(secret: string): string {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure storage (Keychain) is not available')
  }
  return safeStorage.encryptString(secret).toString('base64')
}

export function decryptApiKey(encoded: string): string | null {
  if (!encoded) return null
  if (!safeStorage.isEncryptionAvailable()) return null
  try {
    return safeStorage.decryptString(Buffer.from(encoded, 'base64'))
  } catch {
    return null
  }
}

export function setApiKey(key: string): AIConfigState {
  const trimmed = key.trim()
  if (!trimmed) throw new Error('API key is empty')
  getDb()
    .prepare('UPDATE ai_config SET api_key_enc = ?, updated_at = ? WHERE id = 1')
    .run(encrypt(trimmed), new Date().toISOString())
  return getAIConfigState()
}

export function removeApiKey(): AIConfigState {
  getDb()
    .prepare(
      "UPDATE ai_config SET api_key_enc = '', enabled = 0, consent = 0, updated_at = ? WHERE id = 1"
    )
    .run(new Date().toISOString())
  return getAIConfigState()
}

/** Sanitize a numeric patch field: ignore non-finite/negative values. */
function sanitizeNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : fallback
}

export function updateAIConfig(patch: AIConfigPatch): AIConfigState {
  const r = getAIConfigRow()
  const next = {
    model: patch.model !== undefined ? patch.model.trim() || DEFAULT_MODEL : r.model,
    enabled: patch.enabled !== undefined ? patch.enabled : r.enabled,
    consent: patch.consent !== undefined ? patch.consent : r.consent,
    maxOutputTokens:
      typeof patch.maxOutputTokens === 'number' && Number.isFinite(patch.maxOutputTokens)
        ? Math.max(64, Math.min(8192, Math.floor(patch.maxOutputTokens)))
        : r.maxOutputTokens,
    monthlyBudgetUsd: sanitizeNumber(patch.monthlyBudgetUsd, r.monthlyBudgetUsd),
    priceInPerMTok: sanitizeNumber(patch.priceInPerMTok, r.priceInPerMTok),
    priceOutPerMTok: sanitizeNumber(patch.priceOutPerMTok, r.priceOutPerMTok)
  }
  getDb()
    .prepare(
      `UPDATE ai_config SET model = ?, enabled = ?, consent = ?, max_output_tokens = ?,
       monthly_budget_usd = ?, price_in_per_mtok = ?, price_out_per_mtok = ?, updated_at = ? WHERE id = 1`
    )
    .run(
      next.model,
      next.enabled ? 1 : 0,
      next.consent ? 1 : 0,
      next.maxOutputTokens,
      next.monthlyBudgetUsd,
      next.priceInPerMTok,
      next.priceOutPerMTok,
      new Date().toISOString()
    )
  return getAIConfigState()
}

/** Whether the assistant is allowed to make a cloud request, with a reason if not. */
export function getAIReadiness(): { ready: boolean; reason: string } {
  const r = getAIConfigRow()
  if (!r.apiKeyEnc) return { ready: false, reason: 'No API key configured' }
  if (!r.enabled) return { ready: false, reason: 'AI is disabled' }
  if (!r.consent) return { ready: false, reason: 'Consent not given' }
  if (!decryptApiKey(r.apiKeyEnc)) return { ready: false, reason: 'Stored API key cannot be read' }
  return { ready: true, reason: '' }
}
