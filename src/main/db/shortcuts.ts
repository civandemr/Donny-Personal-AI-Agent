import { getDb } from './index'
import type { Shortcut } from '../../shared/types'

interface ShortcutRow {
  id: number
  name: string
  url: string
  icon_key: string
  sort_order: number
}

function mapShortcut(r: ShortcutRow): Shortcut {
  return { id: r.id, name: r.name, url: r.url, iconKey: r.icon_key, sortOrder: r.sort_order }
}

export function listShortcuts(): Shortcut[] {
  const rows = getDb()
    .prepare('SELECT * FROM shortcuts ORDER BY sort_order ASC, id ASC')
    .all() as unknown as ShortcutRow[]
  return rows.map(mapShortcut)
}

export function getShortcut(id: number): Shortcut | undefined {
  const row = getDb().prepare('SELECT * FROM shortcuts WHERE id = ?').get(id) as unknown as
    | ShortcutRow
    | undefined
  return row ? mapShortcut(row) : undefined
}

export function createShortcut(input: {
  name: string
  url: string
  iconKey?: string
}): Shortcut {
  const next = getDb()
    .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM shortcuts')
    .get() as unknown as { n: number }
  const result = getDb()
    .prepare(
      'INSERT INTO shortcuts (name, url, icon_key, sort_order, created_at) VALUES (?, ?, ?, ?, ?)'
    )
    .run(input.name, input.url, input.iconKey ?? '', next.n, new Date().toISOString())
  return getShortcut(Number(result.lastInsertRowid))!
}

export function updateShortcut(
  id: number,
  patch: { name: string; url: string; iconKey: string }
): Shortcut {
  getDb()
    .prepare('UPDATE shortcuts SET name = ?, url = ?, icon_key = ? WHERE id = ?')
    .run(patch.name, patch.url, patch.iconKey, id)
  return getShortcut(id)!
}

export function deleteShortcut(id: number): void {
  getDb().prepare('DELETE FROM shortcuts WHERE id = ?').run(id)
}

export function reorderShortcuts(ids: number[]): void {
  const db = getDb()
  const update = db.prepare('UPDATE shortcuts SET sort_order = ? WHERE id = ?')
  db.exec('BEGIN;')
  try {
    ids.forEach((id, index) => update.run(index, id))
    db.exec('COMMIT;')
  } catch (err) {
    db.exec('ROLLBACK;')
    throw err
  }
}
