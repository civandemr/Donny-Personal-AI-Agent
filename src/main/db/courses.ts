import { SPACE_COPY } from '../../shared/spaces'
import type { Course, CourseInput, CoursePatch } from '../../shared/types'
import { getDb } from './index'

interface CourseRow {
  id: number
  name: string
  code: string
  color: string
  instructor: string
  brightspace_url: string
  created_at: string
}

function mapCourse(row: CourseRow): Course {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    color: row.color,
    instructor: row.instructor,
    brightspaceUrl: row.brightspace_url,
    createdAt: row.created_at
  }
}

export function listCourses(): Course[] {
  const rows = getDb()
    .prepare('SELECT * FROM courses ORDER BY name ASC')
    .all() as unknown as CourseRow[]
  return rows.map(mapCourse)
}

export function validateSpace(input: { name?: unknown; color?: unknown }): { name: string; color: string } {
  if (typeof input.name !== 'string' || !input.name.trim()) throw new Error(SPACE_COPY.nameRequired)
  const name = input.name.trim()
  if (name.length > 200) throw new Error('Space name is too long')
  const color = input.color === undefined ? SPACE_COPY.defaultColor : input.color
  if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) throw new Error('Space color must be a six-digit hex color')
  return { name, color }
}

export function assertUniqueSpaceName(name: string, exceptId?: number): void {
  if (listCourses().some(c => c.id !== exceptId && c.name.trim().toLowerCase() === name.trim().toLowerCase())) {
    throw new Error('A Space with this name already exists')
  }
}

export function createCourse(input: CourseInput): Course {
  const valid = validateSpace(input)
  assertUniqueSpaceName(valid.name)
  const db = getDb()
  const now = new Date().toISOString()
  const result = db
    .prepare(
      'INSERT INTO courses (name, code, color, instructor, brightspace_url, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(
      valid.name,
      (input.code ?? '').trim(),
      valid.color,
      (input.instructor ?? '').trim(),
      (input.brightspaceUrl ?? '').trim(),
      now
    )
  return getCourse(Number(result.lastInsertRowid))!
}

export function getCourse(id: number): Course | undefined {
  const row = getDb().prepare('SELECT * FROM courses WHERE id = ?').get(id) as unknown as
    | CourseRow
    | undefined
  return row ? mapCourse(row) : undefined
}

export function updateCourse(id: number, patch: CoursePatch): Course {
  const current = getCourse(id)
  if (!current) throw new Error(`Space ${id} not found`)

  const next: Course = {
    id,
    name: patch.name !== undefined ? patch.name.trim() : current.name,
    code: patch.code !== undefined ? patch.code.trim() : current.code,
    color: patch.color !== undefined ? patch.color : current.color,
    instructor: patch.instructor !== undefined ? patch.instructor.trim() : current.instructor,
    brightspaceUrl:
      patch.brightspaceUrl !== undefined
        ? patch.brightspaceUrl.trim()
        : current.brightspaceUrl,
    createdAt: current.createdAt
  }
  validateSpace(next)
  if (patch.name !== undefined) assertUniqueSpaceName(next.name, id)

  getDb()
    .prepare(
      'UPDATE courses SET name = ?, code = ?, color = ?, instructor = ?, brightspace_url = ? WHERE id = ?'
    )
    .run(next.name, next.code, next.color, next.instructor, next.brightspaceUrl, id)

  return getCourse(id)!
}

export function deleteCourse(id: number): void {
  const db = getDb()
  db.exec('BEGIN IMMEDIATE;')
  try {
    // Detach imported tasks owned by this Space's feeds, or assigned directly to
    // the Space (one-time ICS file imports). Deleting a Space must never leave
    // tasks with a dangling feed_id or un-syncable external metadata: those tasks
    // become ordinary manual tasks (recoverable and editable). Manual tasks keep
    // their data and are simply unassigned by the course_id SET NULL cascade.
    db.prepare(
      `UPDATE tasks
       SET external_source = NULL, external_id = NULL, external_url = NULL, feed_id = NULL, recurrence_id = NULL
       WHERE feed_id IN (SELECT id FROM feeds WHERE course_id = ?)
          OR (course_id = ? AND external_source IS NOT NULL)`
    ).run(id, id)
    db.prepare('DELETE FROM courses WHERE id = ?').run(id)
    db.exec('COMMIT;')
  } catch (err) {
    db.exec('ROLLBACK;')
    throw err
  }
}
