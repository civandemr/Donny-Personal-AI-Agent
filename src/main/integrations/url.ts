import { isIP } from 'node:net'
import { isForbiddenIp } from './secureFetch'

export function validateFeedUrl(raw: string): string {
  let parsed: URL
  try {
    parsed = new URL(raw.trim())
  } catch {
    throw new Error('Invalid URL')
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS URLs are allowed')
  }

  if (parsed.username || parsed.password) {
    throw new Error('URLs must not contain credentials')
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.local')) {
    throw new Error('Local addresses are not allowed')
  }

  if (isIP(host) !== 0 && isForbiddenIp(host)) {
    throw new Error('Private or reserved network addresses are not allowed')
  }

  return parsed.toString()
}

const BUILTIN_TRUSTED_DOMAINS = ['brightspace.com', 'd2l.com', 'desire2learn.com']

/** Normalize a configured homepage URL or bare hostname to a lowercase host. */
function normalizeTrustHost(value: string): string | null {
  const raw = value.trim()
  if (!raw) return null
  try {
    return new URL(raw).hostname.toLowerCase().replace(/^\[|\]$/g, '')
  } catch {
    const host = raw.toLowerCase().replace(/^\[|\]$/g, '')
    return host || null
  }
}

/** True when `host` equals a trusted host or is a subdomain of it. */
function hostMatches(host: string, trustedHosts: Iterable<string>): boolean {
  const h = host.toLowerCase()
  for (const trusted of trustedHosts) {
    if (h === trusted || h.endsWith(`.${trusted}`)) return true
  }
  return false
}

/**
 * Validate a URL before opening it in the default browser.
 *
 * Must be HTTPS and its host must exactly match a trusted host (or be a
 * subdomain of one). Trusted hosts are the built-in Brightspace/D2L domains,
 * the configured homepage, and the configured feeds. Registrable-domain guesses
 * are deliberately NOT used, so unrelated institutions that share a public
 * suffix (e.g. two different *.ac.uk hosts) are never treated as peers.
 */
export function validateOpenUrl(raw: string, trustedHosts: string[] = []): string {
  let parsed: URL
  try {
    parsed = new URL(raw.trim())
  } catch {
    throw new Error('Invalid URL')
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS links can be opened')
  }

  const trusted = new Set<string>(BUILTIN_TRUSTED_DOMAINS)
  for (const value of trustedHosts) {
    const host = normalizeTrustHost(value)
    if (host) trusted.add(host)
  }

  if (!hostMatches(parsed.hostname, trusted)) {
    throw new Error('Link is not a trusted Brightspace host')
  }

  return parsed.toString()
}

/**
 * Validate a general external URL (Quick Access shortcuts) before saving/opening.
 * Must be public HTTPS: no credentials, no javascript:/file:, no localhost or
 * private/reserved network targets.
 */
export function validateExternalUrl(raw: string): string {
  return validateFeedUrl(raw)
}
