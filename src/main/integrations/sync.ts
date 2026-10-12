import { safeStorage } from 'electron'
import type { FeedState } from '../../shared/types'
import * as feedDb from '../db/feeds'
import * as taskDb from '../db/tasks'
import * as courseDb from '../db/courses'
import { getTerm } from '../db/preferences'
import { validateFeedUrl } from './url'
import { parseIcs } from './ics'

export const BRIGHTSPACE_SOURCE = 'brightspace'
export const ICS_FILE_SOURCE = 'ics-file'

let syncTimer: ReturnType<typeof setInterval> | null = null
let onSynced: (() => void) | null = null
const syncingIds = new Set<number>()

function encryptUrl(url: string): string {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure storage (Keychain) is not available')
  }
  return safeStorage.encryptString(url).toString('base64')
}

function decryptUrl(encoded: string): string {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure storage (Keychain) is not available')
  }
  return safeStorage.decryptString(Buffer.from(encoded, 'base64'))
}

function toLocalDate(d: Date): string {
  const pad = (n: number): string => (n < 10 ? `0${n}` : String(n))
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function toLocalTime(d: Date): string {
  const pad = (n: number): string => (n < 10 ? `0${n}` : String(n))
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function inTerm(date: string): boolean {
  const term = getTerm()
  if (!term.start || !term.end) return true
  return date >= term.start && date <= term.end
}

interface ImportSpec {
  feedId: number | null
  courseId: number | null
  source: string
}

function importEvents(raw: string, spec: ImportSpec): { count: number; name: string | null } {
  const calendar = parseIcs(raw)
  let count = 0
  for (const ev of calendar.events) {
    if (!ev.start) continue
    const dueDate = toLocalDate(ev.start)
    if (!inTerm(dueDate)) continue
    const dueTime = ev.allDay ? null : toLocalTime(ev.start)
    taskDb.upsertExternal({
      feedId: spec.feedId,
      externalId: ev.uid,
      externalSource: spec.source,
      recurrenceId: ev.recurrenceId,
      externalUrl: ev.url,
      title: ev.title,
      notes: ev.description,
      dueDate,
      dueTime,
      courseId: spec.courseId
    })
    count++
  }
  return { count, name: calendar.name }
}

async function fetchIcs(url: string): Promise<string> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'User-Agent': 'Donny/0.1 (macOS)' }
    })
    if (!res.ok) throw new Error(`Feed request failed (HTTP ${res.status})`)
    return await res.text()
  } finally {
    clearTimeout(timer)
  }
}

function buildFeedState(feed: feedDb.Feed): FeedState {
  const course = feed.courseId != null ? courseDb.getCourse(feed.courseId) : undefined
  return {
    id: feed.id,
    courseId: feed.courseId,
    courseName: course?.name ?? '',
    courseCode: course?.code ?? '',
    feedName: feed.feedName,
    enabled: feed.enabled,
    lastSyncAt: feed.lastSyncAt,
    lastSyncCount: feed.lastSyncCount,
    lastSyncError: feed.lastSyncError,
    syncing: syncingIds.has(feed.id)
  }
}

export function listFeedStates(): FeedState[] {
  return feedDb.listFeeds().map(buildFeedState)
}

/** Hostnames of configured feeds (used to allow-list Brightspace links). Never returns full URLs. */
export function getTrustedBrightspaceHosts(): string[] {
  const hosts: string[] = []
  for (const feed of feedDb.listFeeds()) {
    try {
      hosts.push(new URL(decryptUrl(feed.urlEnc)).hostname)
    } catch {
      // Ignore feeds whose URL cannot be decrypted or parsed.
    }
  }
  return hosts
}

async function syncFeed(feed: feedDb.Feed): Promise<void> {
  if (syncingIds.has(feed.id)) return

  if (feed.courseId == null) {
    feedDb.updateFeedSync(feed.id, {
      lastSyncAt: feed.lastSyncAt,
      lastSyncCount: feed.lastSyncCount,
      lastSyncError: 'Assign a course to this feed before syncing'
    })
    return
  }

  let url: string
  try {
    url = decryptUrl(feed.urlEnc)
    validateFeedUrl(url)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to read stored feed URL'
    feedDb.updateFeedSync(feed.id, {
      lastSyncAt: feed.lastSyncAt,
      lastSyncCount: feed.lastSyncCount,
      lastSyncError: message
    })
    return
  }

  syncingIds.add(feed.id)
  try {
    const raw = await fetchIcs(url)
    const { count, name } = importEvents(raw, {
      feedId: feed.id,
      courseId: feed.courseId,
      source: BRIGHTSPACE_SOURCE
    })
    feedDb.updateFeedSync(feed.id, {
      lastSyncAt: new Date().toISOString(),
      lastSyncCount: count,
      lastSyncError: null,
      feedName: name ?? feed.feedName
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Sync failed'
    feedDb.updateFeedSync(feed.id, {
      lastSyncAt: feed.lastSyncAt,
      lastSyncCount: feed.lastSyncCount,
      lastSyncError: message
    })
  } finally {
    syncingIds.delete(feed.id)
  }
}

export async function syncAllFeeds(): Promise<FeedState[]> {
  const feeds = feedDb.listFeeds().filter((f) => f.enabled)
  for (const feed of feeds) {
    await syncFeed(feed)
  }
  notifySynced()
  return listFeedStates()
}

export async function syncFeedById(id: number): Promise<FeedState[]> {
  const feed = feedDb.getFeed(id)
  if (feed) {
    await syncFeed(feed)
    notifySynced()
  }
  return listFeedStates()
}

export async function addFeed(courseId: number, rawUrl: string): Promise<FeedState[]> {
  const url = validateFeedUrl(rawUrl)
  const feed = feedDb.createFeed(courseId, encryptUrl(url), '')
  await syncFeed(feed)
  notifySynced()
  return listFeedStates()
}

export async function assignFeed(id: number, courseId: number): Promise<FeedState[]> {
  feedDb.setFeedCourse(id, courseId)
  const feed = feedDb.getFeed(id)
  if (feed) {
    await syncFeed(feed)
    notifySynced()
  }
  return listFeedStates()
}

export function removeFeed(id: number): FeedState[] {
  feedDb.deleteFeed(id)
  taskDb.deleteTasksByFeed(id)
  notifySynced()
  return listFeedStates()
}

export function importIcsFile(raw: string, courseId: number): number {
  return importEvents(raw, { feedId: null, courseId, source: ICS_FILE_SOURCE }).count
}

export function startSyncScheduler(): void {
  setTimeout(() => {
    void syncAllFeeds()
  }, 5000)
  syncTimer = setInterval(
    () => {
      void syncAllFeeds()
    },
    30 * 60 * 1000
  )
}

export function stopSyncScheduler(): void {
  if (syncTimer) clearInterval(syncTimer)
  syncTimer = null
}

export function setSyncedListener(fn: () => void): void {
  onSynced = fn
}

function notifySynced(): void {
  onSynced?.()
}
