import type { Priority, Category, Task, TaskInput, TaskPatch } from '../../shared/types'
import { getDb } from './index'

interface TaskRow {
  id: number
  title: string
  notes: string
  completed: number
  priority: string
  category: string
  course_id: number | null
  due_date: string | null
  due_time: string | null
  external_id: string | null
  external_source: string | null
  external_url: string | null
  feed_id: number | null
  recurrence_id: string | null
  created_at: string
  completed_at: string | null
}

const VALID_PRIORITIES = new Set<Priority>(['urgent', 'high', 'medium', 'low'])
const VALID_CATEGORIES = new Set<Category>(['academic', 'personal'])

type TaskChangeListener = (task: Task) => void
type TaskCreatedListener = (task: Task) => void
let taskChangeListener: TaskChangeListener | null = null
let taskCreatedListener: TaskCreatedListener | null = null

export function setTaskChangeListener(listener: TaskChangeListener | null): void {
  taskChangeListener = listener
}

export function setTaskCreatedListener(listener: TaskCreatedListener | null): void {
  taskCreatedListener = listener
}

function notifyTaskChange(task: Task): void {
  taskChangeListener?.(task)
}

function notifyTaskCreated(task: Task): void {
  taskCreatedListener?.(task)
}

function externalSourceLabel(source: string | null): string {
  return source === 'brightspace' ? 'Brightspace' : 'an imported calendar'
}

/**
 * Imported tasks are read-only: their content is owned by the feed and would be
 * silently overwritten on the next sync. Only completion toggling is preserved
 * (upsertExternal keeps `completed`), so a completion-only patch is allowed.
 */
function isCompletionOnly(patch: TaskPatch): boolean {
  return (
    patch.title === undefined &&
    patch.notes === undefined &&
    patch.priority === undefined &&
    patch.category === undefined &&
    patch.courseId === undefined &&
    patch.dueDate === undefined &&
    patch.dueTime === undefined
  )
}

function mapTask(row: TaskRow): Task {
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    completed: row.completed === 1,
    priority: VALID_PRIORITIES.has(row.priority as Priority) ? (row.priority as Priority) : 'medium',
    category: VALID_CATEGORIES.has(row.category as Category)
      ? (row.category as Category)
      : 'personal',
    courseId: row.course_id,
    dueDate: row.due_date,
    dueTime: row.due_time,
    externalId: row.external_id,
    externalSource: row.external_source,
    externalUrl: row.external_url,
    createdAt: row.created_at,
    completedAt: row.completed_at
  }
}

export function listTasks(): Task[] {
  const rows = getDb()
    .prepare(
      'SELECT * FROM tasks ORDER BY completed ASC, due_date IS NULL, due_date ASC, due_time IS NULL, due_time ASC, created_at DESC'
    )
    .all() as unknown as TaskRow[]
  return rows.map(mapTask)
}

export function getTask(id: number): Task | undefined {
  const row = getDb().prepare('SELECT * FROM tasks WHERE id = ?').get(id) as unknown as
    | TaskRow
    | undefined
  return row ? mapTask(row) : undefined
}

export function createTask(input: TaskInput): Task {
  const title = input.title.trim()
  if (!title) throw new Error('Task title is required')

  const priority = VALID_PRIORITIES.has(input.priority as Priority)
    ? (input.priority as Priority)
    : 'medium'
  const category = VALID_CATEGORIES.has(input.category as Category)
    ? (input.category as Category)
    : 'personal'

  const now = new Date().toISOString()
  const result = getDb()
    .prepare(
      `INSERT INTO tasks (title, notes, priority, category, course_id, due_date, due_time, created_at, completed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`
    )
    .run(
      title,
      input.notes ?? '',
      priority,
      category,
      input.courseId ?? null,
      input.dueDate ?? null,
      input.dueTime ?? null,
      now
    )
  const created = getTask(Number(result.lastInsertRowid))!
  notifyTaskCreated(created)
  return created
}

export function updateTask(id: number, patch: TaskPatch): Task {
  const current = getTask(id)
  if (!current) throw new Error(`Task ${id} not found`)
  if (current.externalSource != null && !isCompletionOnly(patch)) {
    throw new Error(`This task is managed by ${externalSourceLabel(current.externalSource)} and cannot be edited.`)
  }

  const title = patch.title !== undefined ? patch.title.trim() : current.title
  if (!title) throw new Error('Task title is required')

  const priority =
    patch.priority !== undefined && VALID_PRIORITIES.has(patch.priority)
      ? patch.priority
      : current.priority
  const category =
    patch.category !== undefined && VALID_CATEGORIES.has(patch.category)
      ? patch.category
      : current.category
  const completed = patch.completed !== undefined ? patch.completed : current.completed
  const completedAt = completed
    ? current.completedAt ?? new Date().toISOString()
    : null

  getDb()
    .prepare(
      `UPDATE tasks
       SET title = ?, notes = ?, priority = ?, category = ?, course_id = ?, due_date = ?, due_time = ?, completed = ?, completed_at = ?
       WHERE id = ?`
    )
    .run(
      title,
      patch.notes !== undefined ? patch.notes : current.notes,
      priority,
      category,
      patch.courseId !== undefined ? patch.courseId : current.courseId,
      patch.dueDate !== undefined ? patch.dueDate : current.dueDate,
      patch.dueTime !== undefined ? patch.dueTime : current.dueTime,
      completed ? 1 : 0,
      completedAt,
      id
    )

  const updated = getTask(id)!
  notifyTaskChange(updated)
  return updated
}

export function setTaskCompleted(id: number, completed: boolean): Task {
  return updateTask(id, { completed })
}

export interface ExternalTaskSpec {
  feedId: number | null
  externalId: string
  externalSource: string
  recurrenceId: string | null
  externalUrl: string | null
  title: string
  notes: string
  dueDate: string | null
  dueTime: string | null
  courseId: number | null
}

export function findByExternal(
  feedId: number | null,
  externalId: string,
  recurrenceId: string | null
): Task | undefined {
  const row = getDb()
    .prepare(
      `SELECT * FROM tasks
       WHERE external_id = ?
         AND IFNULL(recurrence_id, '') = IFNULL(?, '')
         AND IFNULL(feed_id, -1) = IFNULL(?, -1)`
    )
    .get(externalId, recurrenceId, feedId) as unknown as TaskRow | undefined
  return row ? mapTask(row) : undefined
}

export function upsertExternal(spec: ExternalTaskSpec): Task {
  const existing = findByExternal(spec.feedId, spec.externalId, spec.recurrenceId)
  if (existing) {
    getDb()
      .prepare(
        `UPDATE tasks
         SET title = ?, notes = ?, course_id = ?, due_date = ?, due_time = ?, external_url = ?, external_source = ?
         WHERE id = ?`
      )
      .run(
        spec.title,
        spec.notes,
        spec.courseId,
        spec.dueDate,
        spec.dueTime,
        spec.externalUrl,
        spec.externalSource,
        existing.id
      )
    const updated = getTask(existing.id)!
    notifyTaskChange(updated)
    return updated
  }

  const now = new Date().toISOString()
  const result = getDb()
    .prepare(
      `INSERT INTO tasks
       (title, notes, priority, category, course_id, due_date, due_time, external_id, external_source, external_url, feed_id, recurrence_id, created_at, completed)
       VALUES (?, ?, 'medium', 'academic', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
    )
    .run(
      spec.title,
      spec.notes,
      spec.courseId,
      spec.dueDate,
      spec.dueTime,
      spec.externalId,
      spec.externalSource,
      spec.externalUrl,
      spec.feedId,
      spec.recurrenceId,
      now
    )
  const created = getTask(Number(result.lastInsertRowid))!
  notifyTaskCreated(created)
  return created
}

export function deleteTasksByFeed(feedId: number): number {
  const result = getDb().prepare('DELETE FROM tasks WHERE feed_id = ?').run(feedId)
  return Number(result.changes)
}

export function countImportedTasks(): number {
  const row = getDb()
    .prepare('SELECT COUNT(*) AS n FROM tasks WHERE external_source IS NOT NULL')
    .get() as unknown as { n: number }
  return row.n
}

export function countManualTasks(): number {
  const row = getDb()
    .prepare('SELECT COUNT(*) AS n FROM tasks WHERE external_source IS NULL')
    .get() as unknown as { n: number }
  return row.n
}

export function deleteImportedTasks(): number {
  const result = getDb().prepare('DELETE FROM tasks WHERE external_source IS NOT NULL').run()
  return Number(result.changes)
}

export function deleteTask(id: number): void {
  const current = getTask(id)
  if (!current) return
  if (current.externalSource != null) {
    throw new Error(`This task is managed by ${externalSourceLabel(current.externalSource)} and cannot be deleted.`)
  }
  getDb().prepare('DELETE FROM tasks WHERE id = ?').run(id)
}
