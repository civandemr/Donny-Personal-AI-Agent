import { getDb } from './index'

interface FeedRow {
  id: number
  course_id: number | null
  url_enc: string
  feed_name: string
  enabled: number
  last_sync_at: string | null
  last_sync_error: string | null
  last_sync_count: number
  created_at: string
}

export interface Feed {
  id: number
  courseId: number | null
  urlEnc: string
  feedName: string
  enabled: boolean
  lastSyncAt: string | null
  lastSyncError: string | null
  lastSyncCount: number
  createdAt: string
}

function mapFeed(row: FeedRow): Feed {
  return {
    id: row.id,
    courseId: row.course_id,
    urlEnc: row.url_enc,
    feedName: row.feed_name,
    enabled: row.enabled === 1,
    lastSyncAt: row.last_sync_at,
    lastSyncError: row.last_sync_error,
    lastSyncCount: row.last_sync_count,
    createdAt: row.created_at
  }
}

export function listFeeds(): Feed[] {
  const rows = getDb()
    .prepare('SELECT * FROM feeds ORDER BY created_at ASC')
    .all() as unknown as FeedRow[]
  return rows.map(mapFeed)
}

export function getFeed(id: number): Feed | undefined {
  const row = getDb().prepare('SELECT * FROM feeds WHERE id = ?').get(id) as unknown as
    | FeedRow
    | undefined
  return row ? mapFeed(row) : undefined
}

export function createFeed(courseId: number | null, urlEnc: string, feedName: string): Feed {
  const result = getDb()
    .prepare(
      'INSERT INTO feeds (course_id, url_enc, feed_name, enabled, created_at) VALUES (?, ?, ?, 1, ?)'
    )
    .run(courseId, urlEnc, feedName, new Date().toISOString())
  return getFeed(Number(result.lastInsertRowid))!
}

export function setFeedCourse(id: number, courseId: number | null): void {
  getDb().prepare('UPDATE feeds SET course_id = ? WHERE id = ?').run(courseId, id)
}

export function setFeedEnabled(id: number, enabled: boolean): void {
  getDb().prepare('UPDATE feeds SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, id)
}

export function updateFeedSync(
  id: number,
  patch: {
    lastSyncAt: string | null
    lastSyncCount: number
    lastSyncError: string | null
    feedName?: string
  }
): void {
  if (patch.feedName !== undefined) {
    getDb()
      .prepare(
        'UPDATE feeds SET last_sync_at = ?, last_sync_count = ?, last_sync_error = ?, feed_name = ? WHERE id = ?'
      )
      .run(patch.lastSyncAt, patch.lastSyncCount, patch.lastSyncError, patch.feedName, id)
    return
  }
  getDb()
    .prepare(
      'UPDATE feeds SET last_sync_at = ?, last_sync_count = ?, last_sync_error = ? WHERE id = ?'
    )
    .run(patch.lastSyncAt, patch.lastSyncCount, patch.lastSyncError, id)
}

export function deleteFeed(id: number): void {
  getDb().prepare('DELETE FROM feeds WHERE id = ?').run(id)
}
