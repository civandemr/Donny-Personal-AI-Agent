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

export function createCourse(input: CourseInput): Course {
  const db = getDb()
  const now = new Date().toISOString()
  const result = db
    .prepare(
      'INSERT INTO courses (name, code, color, instructor, brightspace_url, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(
      input.name.trim(),
      (input.code ?? '').trim(),
      input.color ?? '#818cf8',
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
  if (!current) throw new Error(`Course ${id} not found`)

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
  if (!next.name) throw new Error('Course name is required')

  getDb()
    .prepare(
      'UPDATE courses SET name = ?, code = ?, color = ?, instructor = ?, brightspace_url = ? WHERE id = ?'
    )
    .run(next.name, next.code, next.color, next.instructor, next.brightspaceUrl, id)

  return getCourse(id)!
}

export function deleteCourse(id: number): void {
  getDb().prepare('DELETE FROM courses WHERE id = ?').run(id)
}
