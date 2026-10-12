import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  fetchCalendarFeed,
  isForbiddenIp,
  type HttpResponse,
  type SecureFetcher
} from '../src/main/integrations/secureFetch'

const PUBLIC = '93.184.216.34'

function mockFetcher(
  dns: Record<string, string[]>,
  responses: HttpResponse[]
): {
  fetcher: SecureFetcher
  calls: { resolve: string[]; get: { url: string; address: string }[] }
} {
  const calls = { resolve: [] as string[], get: [] as { url: string; address: string }[] }
  const fetcher: SecureFetcher = {
    async resolve(hostname) {
      calls.resolve.push(hostname)
      const ips = dns[hostname]
      if (!ips) throw new Error('ENOTFOUND')
      return ips
    },
    async get({ url, address }) {
      calls.get.push({ url, address })
      const next = responses.shift()
      if (!next) throw new Error('unexpected request')
      return next
    }
  }
  return { fetcher, calls }
}

test('isForbiddenIp blocks loopback, private, link-local and reserved ranges', () => {
  const forbidden = [
    '127.0.0.1',
    '10.0.0.5',
    '172.16.0.1',
    '192.168.1.1',
    '169.254.1.1',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::',
    'fe80::1',
    'fc00::1',
    'fd12::1',
    'ff02::1',
    '2001:db8::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:10.0.0.1',
    'not-an-ip'
  ]
  for (const ip of forbidden) {
    assert.equal(isForbiddenIp(ip), true, `should block ${ip}`)
  }
})

test('isForbiddenIp allows public addresses', () => {
  for (const ip of ['8.8.8.8', '1.1.1.1', '93.184.216.34', '2606:4700:4700::1111']) {
    assert.equal(isForbiddenIp(ip), false, `should allow ${ip}`)
  }
})

test('fetches a public https feed and pins the validated address', async () => {
  const { fetcher, calls } = mockFetcher(
    { 'calendar.example.edu': [PUBLIC] },
    [{ status: 200, location: null, body: 'BEGIN:VCALENDAR' }]
  )
  const body = await fetchCalendarFeed('https://calendar.example.edu/feed.ics?token=secret', fetcher)
  assert.equal(body, 'BEGIN:VCALENDAR')
  assert.deepEqual(calls.resolve, ['calendar.example.edu'])
  assert.equal(calls.get.length, 1)
  assert.equal(calls.get[0].address, PUBLIC)
})

test('validates and follows redirects', async () => {
  const { fetcher, calls } = mockFetcher(
    { 'calendar.example.edu': [PUBLIC], 'cdn.example.edu': ['1.1.1.1'] },
    [
      { status: 302, location: 'https://cdn.example.edu/final.ics', body: '' },
      { status: 200, location: null, body: 'ICS' }
    ]
  )
  const body = await fetchCalendarFeed('https://calendar.example.edu/feed.ics', fetcher)
  assert.equal(body, 'ICS')
  assert.deepEqual(calls.resolve, ['calendar.example.edu', 'cdn.example.edu'])
  assert.equal(calls.get[1].address, '1.1.1.1')
})

test('rejects a host that resolves to a private address and never connects', async () => {
  const { fetcher, calls } = mockFetcher({ 'evil.example.com': ['127.0.0.1'] }, [])
  await assert.rejects(
    fetchCalendarFeed('https://evil.example.com/feed.ics', fetcher),
    /forbidden network destination/i
  )
  assert.equal(calls.get.length, 0)
})

test('rejects mixed public/private DNS answers (rebinding)', async () => {
  const { fetcher, calls } = mockFetcher({ 'evil.example.com': [PUBLIC, '10.0.0.5'] }, [])
  await assert.rejects(fetchCalendarFeed('https://evil.example.com/feed.ics', fetcher), /forbidden/i)
  assert.equal(calls.get.length, 0)
})

test('rejects IPv4-mapped IPv6 answers', async () => {
  const { fetcher } = mockFetcher({ 'evil.example.com': ['::ffff:127.0.0.1'] }, [])
  await assert.rejects(fetchCalendarFeed('https://evil.example.com/feed.ics', fetcher), /forbidden/i)
})

test('rejects non-https and credential-bearing URLs without resolving', async () => {
  const http = mockFetcher({}, [])
  await assert.rejects(fetchCalendarFeed('http://calendar.example.edu/f.ics', http.fetcher), /HTTPS/i)
  assert.equal(http.calls.resolve.length, 0)

  const creds = mockFetcher({}, [])
  await assert.rejects(
    fetchCalendarFeed('https://user:pass@calendar.example.edu/f.ics', creds.fetcher),
    /credentials/i
  )
  assert.equal(creds.calls.resolve.length, 0)
})

test('rejects private IP-literal hosts', async () => {
  const { fetcher } = mockFetcher({}, [])
  await assert.rejects(fetchCalendarFeed('https://127.0.0.1/f.ics', fetcher), /forbidden/i)
})

test('rejects a redirect to a forbidden destination', async () => {
  const { fetcher, calls } = mockFetcher(
    { 'calendar.example.edu': [PUBLIC] },
    [{ status: 302, location: 'https://127.0.0.1/internal', body: '' }]
  )
  await assert.rejects(fetchCalendarFeed('https://calendar.example.edu/f.ics', fetcher), /forbidden/i)
  assert.equal(calls.get.length, 1, 'must not follow the redirect to the private host')
})

test('rejects redirect loops', async () => {
  const responses: HttpResponse[] = Array.from({ length: 10 }, () => ({
    status: 302,
    location: 'https://calendar.example.edu/f.ics',
    body: ''
  }))
  const { fetcher } = mockFetcher({ 'calendar.example.edu': [PUBLIC] }, responses)
  await assert.rejects(fetchCalendarFeed('https://calendar.example.edu/f.ics', fetcher), /redirect/i)
})
