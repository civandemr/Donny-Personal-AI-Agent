import { isIP } from 'node:net'

function isPrivateOrReservedIpv4(parts: number[]): boolean {
  const [a, b] = parts
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a >= 224) return true
  return false
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const lower = ip.toLowerCase()
  if (lower === '::' || lower === '::1') return true
  if (lower.startsWith('fe80') || lower.startsWith('fc') || lower.startsWith('fd')) return true
  if (lower.startsWith('ff')) return true
  if (lower.startsWith('2001:db8')) return true
  return false
}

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

  const ipVersion = isIP(host)
  if (ipVersion === 4) {
    const parts = host.split('.').map(Number)
    if (isPrivateOrReservedIpv4(parts)) {
      throw new Error('Private or reserved network addresses are not allowed')
    }
  } else if (ipVersion === 6) {
    if (isPrivateOrReservedIpv6(host)) {
      throw new Error('Private or reserved network addresses are not allowed')
    }
  }

  return parsed.toString()
}

/** Approximate registrable domain (last two labels), good enough for .edu/.com hosts. */
export function registrableDomain(host: string): string {
  const parts = host.toLowerCase().replace(/^\[|\]$/g, '').split('.').filter(Boolean)
  if (parts.length <= 2) return parts.join('.')
  return parts.slice(-2).join('.')
}

const BUILTIN_TRUSTED_DOMAINS = ['brightspace.com', 'd2l.com', 'desire2learn.com']

/**
 * Validate a URL before opening it in the default browser.
 * Must be HTTPS and belong to a trusted Brightspace/institutional domain.
 * Trusted domains come from the configured homepage and the configured feeds.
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

  const domain = registrableDomain(parsed.hostname)
  const trusted = new Set(BUILTIN_TRUSTED_DOMAINS)
  for (const host of trustedHosts) {
    if (host) trusted.add(registrableDomain(host))
  }

  if (!trusted.has(domain)) {
    throw new Error('Link is not a trusted Brightspace domain')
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

