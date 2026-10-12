import { isIP } from 'node:net'
import dns from 'node:dns/promises'
import https from 'node:https'

/**
 * SSRF-hardened fetcher for external calendar feeds.
 *
 * Defends against DNS rebinding / TOCTOU by resolving the hostname once,
 * validating every resolved address, and then connecting to a single pinned
 * address (the hostname is never resolved a second time). Every redirect is
 * re-validated through the same pipeline.
 */

const MAX_BODY_BYTES = 5 * 1024 * 1024
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

export interface HttpResponse {
  status: number
  location: string | null
  body: string
}

export interface SecureFetcher {
  resolve(hostname: string): Promise<string[]>
  get(args: {
    url: string
    address: string
    family: number
    signal: AbortSignal
  }): Promise<HttpResponse>
}

function extractMappedIpv4(ip: string): string | null {
  const dotted = ip.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/)
  if (dotted) return dotted[1]
  const hex = ip.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/)
  if (hex) {
    const hi = parseInt(hex[1], 16)
    const lo = parseInt(hex[2], 16)
    return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`
  }
  const compat = ip.match(/^::(\d{1,3}(?:\.\d{1,3}){3})$/)
  if (compat) return compat[1]
  return null
}

function isForbiddenIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true
  }
  const [a, b, c] = parts
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 100 && b >= 64 && b <= 127) return true // CGNAT 100.64/10
  if (a === 169 && b === 254) return true // link-local
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 0 && c === 0) return true // 192.0.0/24
  if (a === 192 && b === 0 && c === 2) return true // TEST-NET-1
  if (a === 192 && b === 168) return true
  if (a === 198 && (b === 18 || b === 19)) return true // benchmarking
  if (a === 198 && b === 51 && c === 100) return true // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true // TEST-NET-3
  if (a >= 224) return true // multicast + reserved + broadcast
  return false
}

function isForbiddenIpv6(ip: string): boolean {
  if (ip === '::' || ip === '::1') return true
  const first = ip.slice(0, 4)
  if (first.startsWith('fe8') || first.startsWith('fe9') || first.startsWith('fea') || first.startsWith('feb')) {
    return true // fe80::/10 link-local
  }
  if (first.startsWith('fc') || first.startsWith('fd')) return true // fc00::/7 unique-local
  if (first.startsWith('ff')) return true // multicast
  if (ip.startsWith('2001:db8')) return true // documentation
  if (ip.startsWith('64:ff9b')) return true // NAT64
  if (ip.startsWith('2002:')) return true // 6to4 (embeds IPv4)
  return false
}

/** True when an address is loopback, private, link-local, reserved or otherwise unsafe. */
export function isForbiddenIp(raw: string): boolean {
  if (typeof raw !== 'string' || raw.length === 0) return true
  let ip = raw.trim().toLowerCase()
  const zone = ip.indexOf('%')
  if (zone !== -1) ip = ip.slice(0, zone)

  const mapped = extractMappedIpv4(ip)
  if (mapped) return isForbiddenIpv4(mapped)

  const version = isIP(ip)
  if (version === 4) return isForbiddenIpv4(ip)
  if (version === 6) return isForbiddenIpv6(ip)
  return true
}

interface Target {
  url: URL
  address: string
  family: number
}

async function resolveTarget(rawUrl: string, fetcher: SecureFetcher): Promise<Target> {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error('Invalid feed URL')
  }
  if (parsed.protocol !== 'https:') throw new Error('Only HTTPS feed URLs are allowed')
  if (parsed.username || parsed.password) {
    throw new Error('Feed URLs must not contain credentials')
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, '')
  const literalVersion = isIP(host)
  if (literalVersion !== 0) {
    if (isForbiddenIp(host)) throw new Error('Feed host is a forbidden network destination')
    return { url: parsed, address: host, family: literalVersion }
  }

  const addresses = await fetcher.resolve(host)
  if (!addresses || addresses.length === 0) throw new Error('Feed host could not be resolved')
  for (const address of addresses) {
    if (isForbiddenIp(address)) {
      throw new Error('Feed host resolves to a forbidden network destination')
    }
  }
  const address = addresses[0]
  return { url: parsed, address, family: isIP(address) }
}

export interface FetchCalendarOptions {
  maxRedirects?: number
  timeoutMs?: number
  signal?: AbortSignal
}

/** Fetch a calendar feed body with SSRF protections. Never returns the URL in errors. */
export async function fetchCalendarFeed(
  rawUrl: string,
  fetcher: SecureFetcher,
  opts: FetchCalendarOptions = {}
): Promise<string> {
  const maxRedirects = opts.maxRedirects ?? 5
  const timeoutMs = opts.timeoutMs ?? 15000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const signal = opts.signal ?? controller.signal

  try {
    let current = rawUrl
    for (let hop = 0; hop <= maxRedirects; hop++) {
      const target = await resolveTarget(current, fetcher)
      const response = await fetcher.get({
        url: target.url.toString(),
        address: target.address,
        family: target.family,
        signal
      })

      if (REDIRECT_STATUSES.has(response.status)) {
        if (!response.location) throw new Error('Feed redirect without a destination')
        current = new URL(response.location, target.url).toString()
        continue
      }
      if (response.status < 200 || response.status >= 300) {
        throw new Error(`Feed request failed (HTTP ${response.status})`)
      }
      return response.body
    }
    throw new Error('Feed redirect limit exceeded')
  } finally {
    clearTimeout(timer)
  }
}

/** Real fetcher: pins the connection to the already-validated address. */
export function createSecureFetcher(): SecureFetcher {
  return {
    async resolve(hostname: string): Promise<string[]> {
      const records = await dns.lookup(hostname, { all: true, verbatim: true })
      return records.map((r) => r.address)
    },
    get(args): Promise<HttpResponse> {
      return new Promise<HttpResponse>((resolve, reject) => {
        const u = new URL(args.url)
        const options: https.RequestOptions & {
          lookup: (
            hostname: string,
            options: unknown,
            callback: (err: NodeJS.ErrnoException | null, address: string, family: number) => void
          ) => void
        } = {
          hostname: u.hostname,
          port: u.port || 443,
          path: `${u.pathname}${u.search}`,
          method: 'GET',
          headers: {
            Host: u.host,
            'User-Agent': 'Donny/0.1 (macOS)',
            Accept: 'text/calendar, text/plain, */*'
          },
          servername: u.hostname,
          signal: args.signal,
          lookup: (_hostname, _opts, callback) => callback(null, args.address, args.family)
        }

        const req = https.request(options, (res) => {
          const status = res.statusCode ?? 0
          if (status >= 300 && status < 400) {
            res.resume()
            resolve({ status, location: (res.headers.location as string) ?? null, body: '' })
            return
          }
          const chunks: Buffer[] = []
          let size = 0
          res.on('data', (chunk: Buffer) => {
            size += chunk.length
            if (size > MAX_BODY_BYTES) {
              req.destroy(new Error('Feed response is too large'))
              return
            }
            chunks.push(chunk)
          })
          res.on('end', () =>
            resolve({ status, location: null, body: Buffer.concat(chunks).toString('utf8') })
          )
          res.on('error', reject)
        })
        req.on('error', reject)
        req.end()
      })
    }
  }
}
