import { SPACE_COPY } from '../../shared/spaces'
import { getDb } from '../db'
import {
  getEffectiveTimezone,
  getProfile,
  isProfileConfigured,
  localDateInTimezone
} from '../db/profile'
import { getApprovalHistory } from './approvals'
import { getAppAwareness, getIntegrationStatus } from './awareness'

/**
 * Tool layer for the assistant.
 *
 * Read tools execute parameterized SELECTs only. The `propose_*` tools are
 * marked `requiresApproval` and are intercepted by the chat layer to create a
 * pending approval; they never touch the tasks table themselves. Tool results
 * are the ONLY task/course data that may be sent to the AI provider.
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
  // Effective timezone from the saved profile (system mode follows the OS).
  return localDateInTimezone(getEffectiveTimezone())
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
  id: number
  title: string
  notes: string
  completed: number
  priority: string
  category: string
  due_date: string | null
  due_time: string | null
  course: string | null
  external_source: string | null
}

function mapTask(r: TaskRow): Record<string, unknown> {
  return {
    id: r.id,
    title: r.title,
    course: r.course ?? undefined,
    dueDate: r.due_date ?? undefined,
    dueTime: r.due_time ?? undefined,
    priority: r.priority,
    category: r.category,
    completed: r.completed === 1,
    source: r.external_source ?? undefined,
    notes: r.notes ? truncate(r.notes, 160) : undefined
  }
}

const TASK_SELECT = `
  SELECT t.id, t.title, t.notes, t.completed, t.priority, t.category,
         t.due_date, t.due_time, t.external_source, COALESCE(NULLIF(c.code, ''), c.name) AS course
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
    where.push('(c.code LIKE ? OR c.name LIKE ?)')
    params.push(`%${args.courseCode.trim()}%`, `%${args.courseCode.trim()}%`)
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
    throw new Error('space is required')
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

function findTasks(args: Record<string, unknown>): unknown {
  if (typeof args.query !== 'string' || !args.query.trim()) throw new Error('query is required')
  if (args.courseCode !== undefined && typeof args.courseCode !== 'string') {
    throw new Error('courseCode must be a string')
  }
  const includeCompleted = args.includeCompleted === true
  const limit = clampInt(args.limit, 1, 50, 20)
  const like = `%${args.query.trim()}%`
  const where = ['t.title LIKE ?']
  const params: (string | number)[] = [like]
  if (!includeCompleted) where.push('t.completed = 0')
  if (typeof args.courseCode === 'string' && args.courseCode.trim()) {
    where.push('(c.code LIKE ? OR c.name LIKE ?)')
    params.push(`%${args.courseCode.trim()}%`, `%${args.courseCode.trim()}%`)
  }
  const rows = getDb()
    .prepare(
      `${TASK_SELECT} WHERE ${where.join(' AND ')}
       ORDER BY t.completed ASC, t.due_date IS NULL, t.due_date ASC LIMIT ?`
    )
    .all(...params, limit) as unknown as TaskRow[]
  return { query: args.query, matches: rows.map(mapTask) }
}

function listCourses(): unknown {
  const rows = getDb()
    .prepare('SELECT id, code, name, instructor FROM courses ORDER BY name ASC')
    .all() as unknown as { id: number; code: string; name: string; instructor: string }[]
  return {
    courses: rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      instructor: r.instructor || undefined
    }))
  }
}

function approvalHistory(args: Record<string, unknown>): unknown {
  const limit = clampInt(args.limit, 1, 50, 20)
  const status = typeof args.status === 'string' ? args.status : undefined
  const conversationId =
    typeof args.conversationId === 'number' && Number.isInteger(args.conversationId)
      ? args.conversationId
      : undefined
  // Never expose internal proposal ids to the model; the factual outcome is all
  // it needs to answer questions about past actions.
  const proposals = getApprovalHistory({ conversationId, limit, status }).map((h) => ({
    actionType: h.actionType,
    status: h.status,
    taskId: h.taskId,
    executedTaskId: h.executedTaskId,
    summary: h.summary,
    error: h.error,
    createdAt: h.createdAt,
    resolvedAt: h.resolvedAt
  }))
  return { proposals }
}

function appCapabilities(): unknown {
  return getAppAwareness()
}

function integrationStatus(): unknown {
  return { integration: getIntegrationStatus() }
}

function userProfile(): unknown {
  const profile = getProfile()
  const out: Record<string, unknown> = {
    configured: isProfileConfigured(profile),
    preferredLanguage: profile.preferredLanguage,
    timezoneMode: profile.timezoneMode,
    effectiveTimezone: getEffectiveTimezone(profile)
  }
  // Only include details the user actually provided. Never invent, never send empty fields.
  if (profile.displayName) out.displayName = profile.displayName
  if (profile.university) out.university = profile.university
  return out
}

const EXECUTORS: Record<string, (args: Record<string, unknown>) => unknown> = {
  list_tasks: listTasks,
  find_tasks: findTasks,
  get_upcoming_deadlines: upcomingDeadlines,
  get_tasks_by_course: tasksByCourse,
  get_calendar_events: calendarEvents,
  list_courses: listCourses,
  get_approval_history: approvalHistory,
  get_capabilities: appCapabilities,
  get_integration_status: integrationStatus,
  get_user_profile: userProfile
}

export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: 'list_tasks',
    description:
      "List the user's tasks. Optionally filter by completion, space code, and due-date range.",
    parameters: {
      type: 'object',
      properties: {
        completed: { type: 'boolean', description: 'Filter by completion status' },
        courseCode: { type: 'string', description: 'Space code, e.g. "CS 436"' },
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
    description: 'List tasks for a space matched by code or name.',
    parameters: {
      type: 'object',
      properties: {
        course: { type: 'string', description: 'Space code or name' },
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
    description: "List the user's spaces with their ids.",
    parameters: { type: 'object', properties: {} },
    requiresApproval: false
  },
  {
    name: 'get_approval_history',
    description:
      'Read the recorded history of AI action proposals (create/update/complete), including their final status (pending/approved/rejected/failed/expired) and executed task ids. Use this to answer questions about what actions were proposed, approved, or rejected. Base answers on this record, never on memory.',
    parameters: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['pending', 'approved', 'rejected', 'failed', 'expired'],
          description: 'Optional status filter'
        },
        limit: { type: 'integer', description: 'Max results (1-50)' }
      }
    },
    requiresApproval: false
  },
  {
    name: 'get_capabilities',
    description:
      'Report what Donny can and cannot do, which task actions require an Approval Card, and whether this is the normal or development build. Use this for "what can you do", "can you do X", and environment questions instead of guessing.',
    parameters: { type: 'object', properties: {} },
    requiresApproval: false
  },
  {
    name: 'get_integration_status',
    description:
      'Report the status of the Brightspace integration: configured ICS feeds, last successful sync time, last sync error (sanitized), and whether automatic syncing is enabled. Brightspace here uses a private ICS calendar subscription URL, not OAuth. Never returns private URLs or credentials.',
    parameters: { type: 'object', properties: {} },
    requiresApproval: false
  },
  {
    name: 'get_user_profile',
    description:
      "Read the user's saved personal profile: display name, preferred language, university and effective timezone. Use this when the user asks about their own saved details (e.g. \"do you know who I am\", \"what language do I prefer\", \"what's my timezone\"). Only returns details the user has provided. Never invent missing details.",
    parameters: { type: 'object', properties: {} },
    requiresApproval: false
  },
  {
    name: 'find_tasks',
    description:
      'Search the user\'s tasks by title text. Use this to identify the correct task id before proposing an update or completion, and to detect ambiguity.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Title text to search for' },
        courseCode: { type: 'string', description: 'Optional space code filter' },
        includeCompleted: { type: 'boolean', description: 'Include completed tasks' },
        limit: { type: 'integer', description: 'Max results (1-50)' }
      },
      required: ['query']
    },
    requiresApproval: false
  },
  {
    name: 'propose_create_space',
    description: 'Propose creating a Space with a name and color. Only prepares an Approval Card; explicit user approval is required before creation. Space editing and deletion are unsupported.',
    parameters: { type: 'object', additionalProperties: false, properties: {
      name: { type: 'string', description: 'Space name supplied by the user' },
      color: { type: 'string', description: `Six-digit hex color; omitted color uses ${SPACE_COPY.defaultColor}` }
    }, required: ['name'] },
    requiresApproval: true
  },
  {
    name: 'propose_create_task',
    description:
      'Propose creating a new task. This does NOT create the task: it creates a pending approval card the user must Approve. Never say the task is created until it is approved. Use the local date context for natural-language dates and only set dueTime when the user gave a time.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Task title' },
        dueDate: { type: 'string', description: 'Due date as YYYY-MM-DD in the local timezone' },
        dueTime: { type: 'string', description: 'Due time as HH:MM (24h). Omit if no time was given' },
        priority: { type: 'string', enum: ['urgent', 'high', 'medium', 'low'] },
        category: { type: 'string', enum: ['academic', 'personal'] },
        courseId: { type: 'integer', description: 'Optional Space id from list_courses (Academic or Personal tasks)' },
        notes: { type: 'string', description: 'Optional notes' }
      },
      required: ['title']
    },
    requiresApproval: true
  },
  {
    name: 'propose_update_task',
    description:
      'Propose changing an existing task (title, schedule, priority, category, space, notes). Requires the stable taskId found via find_tasks/list_tasks. This does NOT change the task until the user approves. Set a field to null to clear it.',
    parameters: {
      type: 'object',
      properties: {
        taskId: { type: 'integer', description: 'Stable task id' },
        title: { type: 'string' },
        dueDate: { type: 'string', description: 'YYYY-MM-DD or null to clear' },
        dueTime: { type: 'string', description: 'HH:MM or null to clear' },
        priority: { type: 'string', enum: ['urgent', 'high', 'medium', 'low'] },
        category: { type: 'string', enum: ['academic', 'personal'] },
        courseId: { type: 'integer', description: 'Space id or null to clear' },
        notes: { type: 'string' }
      },
      required: ['taskId']
    },
    requiresApproval: true
  },
  {
    name: 'propose_complete_task',
    description:
      'Propose marking an existing task completed, or reopening it. Requires the stable taskId. This does NOT change the task until the user approves.',
    parameters: {
      type: 'object',
      properties: {
        taskId: { type: 'integer', description: 'Stable task id' },
        completed: { type: 'boolean', description: 'true to complete, false to reopen' }
      },
      required: ['taskId', 'completed']
    },
    requiresApproval: true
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
