import { getDb } from '../db'

/**
 * Read-only tool layer for the assistant.
 *
 * Every tool is explicitly defined, argument-validated, and uses parameterized
 * SQL. No tool can modify data. Tool results are the ONLY task/course data that
 * may be sent to the AI provider.
 */

export interface ToolDefinition {
  name: string
  description: string
  parameters: Record<string, unknown>
  requiresApproval: boolean
}

export interface ToolResult {
  ok: boolean
  data?: unknown
  error?: string
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function todayLocal(): string {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function addDaysLocal(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  date.setDate(date.getDate() + days)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function isISODate(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
}

function clampInt(v: unknown, min: number, max: number, def: number): number {
  const n = typeof v === 'number' ? Math.floor(v) : NaN
  if (!Number.isFinite(n)) return def
  return Math.max(min, Math.min(max, n))
}

function truncate(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n)}…` : s
}

interface TaskRow {
  title: string
  notes: string
  completed: number
  priority: string
  due_date: string | null
  due_time: string | null
  course: string | null
}

function mapTask(r: TaskRow): Record<string, unknown> {
  return {
    title: r.title,
    course: r.course ?? undefined,
    dueDate: r.due_date ?? undefined,
    dueTime: r.due_time ?? undefined,
    priority: r.priority,
    completed: r.completed === 1,
    notes: r.notes ? truncate(r.notes, 160) : undefined
  }
}

const TASK_SELECT = `
  SELECT t.title, t.notes, t.completed, t.priority, t.due_date, t.due_time, c.code AS course
  FROM tasks t LEFT JOIN courses c ON c.id = t.course_id
`

function listTasks(args: Record<string, unknown>): unknown {
  if (args.completed !== undefined && typeof args.completed !== 'boolean') {
    throw new Error('completed must be a boolean')
  }
  if (args.courseCode !== undefined && typeof args.courseCode !== 'string') {
    throw new Error('courseCode must be a string')
  }
  if (args.from !== undefined && !isISODate(args.from)) throw new Error('from must be YYYY-MM-DD')
  if (args.to !== undefined && !isISODate(args.to)) throw new Error('to must be YYYY-MM-DD')

  const where: string[] = []
  const params: (string | number)[] = []
  if (typeof args.completed === 'boolean') {
    where.push('t.completed = ?')
    params.push(args.completed ? 1 : 0)
  }
  if (typeof args.courseCode === 'string' && args.courseCode.trim()) {
    where.push('c.code LIKE ?')
    params.push(`%${args.courseCode.trim()}%`)
  }
  if (isISODate(args.from)) {
    where.push('t.due_date >= ?')
    params.push(args.from)
  }
  if (isISODate(args.to)) {
    where.push('t.due_date <= ?')
    params.push(args.to)
  }
  const limit = clampInt(args.limit, 1, 50, 20)
  const sql = `${TASK_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY t.completed ASC, t.due_date IS NULL, t.due_date ASC, t.due_time IS NULL, t.due_time ASC
    LIMIT ?`
  const rows = getDb().prepare(sql).all(...params, limit) as unknown as TaskRow[]
  return { tasks: rows.map(mapTask) }
}

function upcomingDeadlines(args: Record<string, unknown>): unknown {
  const days = clampInt(args.days, 1, 90, 7)
  const from = todayLocal()
  const to = addDaysLocal(from, days)
  const rows = getDb()
    .prepare(
      `${TASK_SELECT} WHERE t.completed = 0 AND t.due_date IS NOT NULL AND t.due_date >= ? AND t.due_date <= ?
       ORDER BY t.due_date ASC, t.due_time IS NULL, t.due_time ASC LIMIT 50`
    )
    .all(from, to) as unknown as TaskRow[]
  return { from, to, tasks: rows.map(mapTask) }
}

function tasksByCourse(args: Record<string, unknown>): unknown {
  if (typeof args.course !== 'string' || !args.course.trim()) {
    throw new Error('course is required')
  }
  const includeCompleted = args.includeCompleted === true
  const limit = clampInt(args.limit, 1, 50, 30)
  const like = `%${args.course.trim()}%`
  const rows = getDb()
    .prepare(
      `${TASK_SELECT} WHERE (c.code LIKE ? OR c.name LIKE ?) ${includeCompleted ? '' : 'AND t.completed = 0'}
       ORDER BY t.due_date IS NULL, t.due_date ASC, t.due_time IS NULL, t.due_time ASC LIMIT ?`
    )
    .all(like, like, limit) as unknown as TaskRow[]
  return { course: args.course, tasks: rows.map(mapTask) }
}

function calendarEvents(args: Record<string, unknown>): unknown {
  const from = isISODate(args.from) ? args.from : todayLocal()
  const to = isISODate(args.to) ? args.to : addDaysLocal(from, 14)
  const rows = getDb()
    .prepare(
      `${TASK_SELECT} WHERE t.due_date IS NOT NULL AND t.due_date >= ? AND t.due_date <= ?
       ORDER BY t.due_date ASC, t.due_time IS NULL, t.due_time ASC LIMIT 80`
    )
    .all(from, to) as unknown as TaskRow[]
  return { from, to, events: rows.map(mapTask) }
}

function listCourses(): unknown {
  const rows = getDb()
    .prepare('SELECT id, code, name, instructor FROM courses ORDER BY name ASC')
    .all() as unknown as { id: number; code: string; name: string; instructor: string }[]
  return { courses: rows.map((r) => ({ code: r.code, name: r.name, instructor: r.instructor || undefined })) }
}

const EXECUTORS: Record<string, (args: Record<string, unknown>) => unknown> = {
  list_tasks: listTasks,
  get_upcoming_deadlines: upcomingDeadlines,
  get_tasks_by_course: tasksByCourse,
  get_calendar_events: calendarEvents,
  list_courses: listCourses
}

export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: 'list_tasks',
    description:
      "List the user's tasks. Optionally filter by completion, course code, and due-date range.",
    parameters: {
      type: 'object',
      properties: {
        completed: { type: 'boolean', description: 'Filter by completion status' },
        courseCode: { type: 'string', description: 'Course code, e.g. "CS 436"' },
        from: { type: 'string', description: 'Start due date (YYYY-MM-DD), inclusive' },
        to: { type: 'string', description: 'End due date (YYYY-MM-DD), inclusive' },
        limit: { type: 'integer', description: 'Max results (1-50)' }
      }
    },
    requiresApproval: false
  },
  {
    name: 'get_upcoming_deadlines',
    description: 'List incomplete tasks due within the next N days (default 7), soonest first.',
    parameters: {
      type: 'object',
      properties: { days: { type: 'integer', description: 'Number of days ahead (1-90)' } }
    },
    requiresApproval: false
  },
  {
    name: 'get_tasks_by_course',
    description: 'List tasks for a course matched by code or name.',
    parameters: {
      type: 'object',
      properties: {
        course: { type: 'string', description: 'Course code or name' },
        includeCompleted: { type: 'boolean', description: 'Include completed tasks' }
      },
      required: ['course']
    },
    requiresApproval: false
  },
  {
    name: 'get_calendar_events',
    description: 'List tasks/events with due dates in a date range.',
    parameters: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Start date (YYYY-MM-DD)' },
        to: { type: 'string', description: 'End date (YYYY-MM-DD)' }
      }
    },
    requiresApproval: false
  },
  {
    name: 'list_courses',
    description: "List the user's courses.",
    parameters: { type: 'object', properties: {} },
    requiresApproval: false
  }
]

export function toOpenAITools(): { type: 'function'; function: { name: string; description: string; parameters: unknown } }[] {
  return TOOL_DEFINITIONS.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters
    }
  }))
}

export function executeTool(name: string, args: unknown): ToolResult {
  const exec = EXECUTORS[name]
  if (!exec) return { ok: false, error: `Unknown tool: ${name}` }
  const safeArgs = args && typeof args === 'object' ? (args as Record<string, unknown>) : {}
  try {
    return { ok: true, data: exec(safeArgs) }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Tool execution failed' }
  }
}
