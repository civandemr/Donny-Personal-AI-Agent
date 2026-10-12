import type { Category, Priority, TaskInput, TaskPatch } from '../shared/types'
import { getCourse } from './db/courses'

/**
 * Trusted-boundary validation for manual task mutations arriving over IPC.
 *
 * The renderer is not a trust boundary: every task create/update/toggle/delete
 * argument is re-validated here in the main process before it reaches the
 * database. Unknown fields, bad ids, malformed dates/times and unknown course
 * references are rejected. Pure apart from the course-existence lookup.
 */

export const MAX_TITLE = 200
export const MAX_NOTES = 4000
const MAX_ID = Number.MAX_SAFE_INTEGER

const VALID_PRIORITIES = new Set<Priority>(['urgent', 'high', 'medium', 'low'])
const VALID_CATEGORIES = new Set<Category>(['academic', 'personal'])

const INPUT_KEYS = new Set(['title', 'notes', 'priority', 'category', 'courseId', 'dueDate', 'dueTime'])
const PATCH_KEYS = new Set([...INPUT_KEYS, 'completed'])

export function assertTaskId(id: unknown): number {
  if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0 || id > MAX_ID) {
    throw new Error('Invalid task id')
  }
  return id
}

export function assertCompleted(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('completed must be a boolean')
  return value
}

/**
 * Validate the effective schedule after merging a patch with existing state.
 * A non-null time is only valid when a due date is present.
 */
export function assertScheduleConsistency(next: {
  dueDate: string | null
  dueTime: string | null
}): void {
  if (next.dueTime && !next.dueDate) throw new Error('dueTime requires a dueDate')
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function assertKnownKeys(input: Record<string, unknown>, allowed: Set<string>): void {
  for (const key of Object.keys(input)) {
    if (input[key] === undefined) continue
    if (!allowed.has(key)) throw new Error(`Unsupported task field: ${key}`)
  }
}

function readString(value: unknown, name: string, max: number): string {
  if (typeof value !== 'string') throw new Error(`${name} must be a string`)
  if (value.length > max) throw new Error(`${name} is too long`)
  return value
}

function readDate(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error('dueDate must be YYYY-MM-DD')
  }
  const [y, m, d] = value.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) {
    throw new Error('dueDate is not a valid calendar date')
  }
  return value
}

function readTime(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{2}:\d{2}$/.test(value)) {
    throw new Error('dueTime must be HH:MM')
  }
  const [h, min] = value.split(':').map(Number)
  if (h > 23 || min > 59) throw new Error('dueTime is not a valid time')
  return value
}

function readCourseId(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new Error('courseId must be a positive integer or null')
  }
  if (!getCourse(value)) throw new Error(`Unknown course: ${value}`)
  return value
}

function readPriority(value: unknown): Priority {
  if (typeof value !== 'string' || !VALID_PRIORITIES.has(value as Priority)) {
    throw new Error('invalid priority')
  }
  return value as Priority
}

function readCategory(value: unknown): Category {
  if (typeof value !== 'string' || !VALID_CATEGORIES.has(value as Category)) {
    throw new Error('invalid category')
  }
  return value as Category
}

export function validateTaskInput(raw: unknown): TaskInput {
  if (!isPlainObject(raw)) throw new Error('Task input must be an object')
  assertKnownKeys(raw, INPUT_KEYS)

  if (raw.title === undefined) throw new Error('title is required')
  const title = readString(raw.title, 'title', MAX_TITLE).trim()
  if (!title) throw new Error('title cannot be empty')

  const out: TaskInput = { title }
  if (raw.notes !== undefined) out.notes = readString(raw.notes, 'notes', MAX_NOTES)
  if (raw.priority !== undefined) out.priority = readPriority(raw.priority)
  if (raw.category !== undefined) out.category = readCategory(raw.category)
  if (raw.courseId !== undefined) {
    out.courseId = raw.courseId === null ? null : readCourseId(raw.courseId)
  }
  if (raw.dueDate !== undefined) {
    out.dueDate = raw.dueDate === null ? null : readDate(raw.dueDate)
  }
  if (raw.dueTime !== undefined) {
    out.dueTime = raw.dueTime === null ? null : readTime(raw.dueTime)
  }
  if (out.dueTime && !out.dueDate) throw new Error('dueTime requires a dueDate')
  return out
}

export function validateTaskPatch(raw: unknown): TaskPatch {
  if (!isPlainObject(raw)) throw new Error('Task patch must be an object')
  assertKnownKeys(raw, PATCH_KEYS)

  const out: TaskPatch = {}
  if (raw.title !== undefined) {
    const title = readString(raw.title, 'title', MAX_TITLE).trim()
    if (!title) throw new Error('title cannot be empty')
    out.title = title
  }
  if (raw.notes !== undefined) out.notes = readString(raw.notes, 'notes', MAX_NOTES)
  if (raw.priority !== undefined) out.priority = readPriority(raw.priority)
  if (raw.category !== undefined) out.category = readCategory(raw.category)
  if (raw.courseId !== undefined) {
    out.courseId = raw.courseId === null ? null : readCourseId(raw.courseId)
  }
  if (raw.dueDate !== undefined) {
    out.dueDate = raw.dueDate === null ? null : readDate(raw.dueDate)
  }
  if (raw.dueTime !== undefined) {
    out.dueTime = raw.dueTime === null ? null : readTime(raw.dueTime)
  }
  if (raw.completed !== undefined) out.completed = assertCompleted(raw.completed)

  if (out.dueTime && out.dueDate === null) throw new Error('dueTime requires a dueDate')
  if (Object.keys(out).length === 0) throw new Error('No supported fields were provided')
  return out
}
