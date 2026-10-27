import { randomUUID } from 'node:crypto'
import type {
  ApprovalProposal,
  ApprovalResult,
  Category,
  Priority,
  ProposalStatus,
  Task,
  TaskActionType,
  TaskPatchFields,
  TaskSnapshot
} from '../../shared/types'
import { getDb } from '../db'
import * as tasks from '../db/tasks'
import { createCourse, validateSpace, assertUniqueSpaceName, getCourse } from '../db/courses'
import { hasActionIntent, hasExplicitDuplicateIntent } from './intent'
import { consumeProposalPermit, issueProposalPermit, type ProposalPermit } from './proposalPermit'

/**
 * AI Actions approval system.
 *
 * Security boundary between the (untrusted) AI model and the database:
 *  - the model can only PROPOSE an action; it can never write directly
 *  - every proposal is stored locally with a random id, a frozen snapshot and
 *    an expiry time
 *  - execution happens only through `approveProposal`, which revalidates all
 *    inputs, checks ownership/Brightspace, detects stale updates, enforces
 *    single-use, and writes inside a SQLite transaction with post-write
 *    verification.
 *
 * This module has no Electron imports so it is unit-testable in isolation.
 */

/** Pending proposals expire after 30 minutes. */
export const PROPOSAL_TTL_MS = 30 * 60 * 1000

const VALID_ACTIONS = new Set<TaskActionType>(['create_task', 'update_task', 'complete_task', 'create_space'])
const VALID_PRIORITIES = new Set<Priority>(['urgent', 'high', 'medium', 'low'])
const VALID_CATEGORIES = new Set<Category>(['academic', 'personal'])
const MAX_TITLE = 200
const MAX_NOTES = 4000

const CREATE_KEYS = ['title', 'notes', 'priority', 'category', 'courseId', 'dueDate', 'dueTime'] as const
const UPDATE_KEYS = ['title', 'notes', 'priority', 'category', 'courseId', 'dueDate', 'dueTime'] as const
const COMPLETE_KEYS = ['completed'] as const

/** Error types that must never mark a healthy proposal as failed. */
class ProposalConflictError extends Error {}
class ProposalExpiredError extends Error {}

const CORRUPT_PROPOSAL = 'This proposal is corrupted and cannot be executed'

interface ApprovalRow {
  id: string
  conversation_id: number | null
  action_type: string
  status: string
  fields: string
  before: string | null
  task_id: number | null
  summary: string
  error: string | null
  created_at: string
  expires_at: string
  resolved_at: string | null
  executed_task_id: number | null
  explicit_duplicate: number
}

function isISODate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const [y, m, d] = v.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d
}

function isTime(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{2}:\d{2}$/.test(v)) return false
  const [h, m] = v.split(':').map(Number)
  return h >= 0 && h <= 23 && m >= 0 && m <= 59
}

function snapshot(task: Task): TaskSnapshot {
  return {
    id: task.id,
    title: task.title,
    notes: task.notes,
    completed: task.completed,
    priority: task.priority,
    category: task.category,
    courseId: task.courseId,
    dueDate: task.dueDate,
    dueTime: task.dueTime,
    externalSource: task.externalSource
  }
}

function sameSnapshot(a: TaskSnapshot, b: TaskSnapshot): boolean {
  return (
    a.title === b.title &&
    a.notes === b.notes &&
    a.completed === b.completed &&
    a.priority === b.priority &&
    a.category === b.category &&
    a.courseId === b.courseId &&
    a.dueDate === b.dueDate &&
    a.dueTime === b.dueTime &&
    a.externalSource === b.externalSource
  )
}

/**
 * Strictly validate model/user supplied fields. Unknown keys are rejected so
 * the model cannot smuggle extra columns or SQL through.
 */
export function validateFields(
  actionType: TaskActionType,
  raw: unknown,
  opts: { requireTitle?: boolean } = {}
): TaskPatchFields {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Action fields must be an object')
  }
  const input = raw as Record<string, unknown>
  if (actionType === 'create_space') {
    if (Object.keys(input).some(k => !['name', 'color'].includes(k))) throw new Error('Unsupported Space field')
    return validateSpace(input)
  }
  const allowed: readonly string[] =
    actionType === 'complete_task' ? COMPLETE_KEYS : actionType === 'create_task' ? CREATE_KEYS : UPDATE_KEYS
  for (const key of Object.keys(input)) {
    if (input[key] === undefined) continue
    if (!allowed.includes(key)) throw new Error(`Unsupported field for ${actionType}: ${key}`)
  }

  const out: TaskPatchFields = {}

  if (input.title !== undefined) {
    if (typeof input.title !== 'string') throw new Error('title must be a string')
    const title = input.title.trim()
    if (!title) throw new Error('title cannot be empty')
    if (title.length > MAX_TITLE) throw new Error('title is too long')
    out.title = title
  } else if (opts.requireTitle || actionType === 'create_task') {
    throw new Error('title is required')
  }

  if (input.notes !== undefined) {
    if (typeof input.notes !== 'string') throw new Error('notes must be a string')
    if (input.notes.length > MAX_NOTES) throw new Error('notes are too long')
    out.notes = input.notes
  }

  if (input.priority !== undefined) {
    if (!VALID_PRIORITIES.has(input.priority as Priority)) throw new Error('invalid priority')
    out.priority = input.priority as Priority
  }

  if (input.category !== undefined) {
    if (!VALID_CATEGORIES.has(input.category as Category)) throw new Error('invalid category')
    out.category = input.category as Category
  }

  if (input.courseId !== undefined) {
    if (input.courseId === null) {
      out.courseId = null
    } else {
      if (typeof input.courseId !== 'number' || !Number.isInteger(input.courseId) || input.courseId <= 0) {
        throw new Error('courseId must be a positive integer or null')
      }
      if (!getCourse(input.courseId)) throw new Error(`Unknown space: ${input.courseId}`)
      out.courseId = input.courseId
    }
  }

  if (input.dueDate !== undefined) {
    if (input.dueDate === null) out.dueDate = null
    else if (isISODate(input.dueDate)) out.dueDate = input.dueDate
    else throw new Error('dueDate must be YYYY-MM-DD or null')
  }

  if (input.dueTime !== undefined) {
    if (input.dueTime === null) out.dueTime = null
    else if (isTime(input.dueTime)) out.dueTime = input.dueTime
    else throw new Error('dueTime must be HH:MM or null')
  }

  if (input.completed !== undefined) {
    if (typeof input.completed !== 'boolean') throw new Error('completed must be a boolean')
    out.completed = input.completed
  }

  // For creation there is no pre-existing date, so a time requires a date here.
  // For updates the caller validates the effective schedule against the task.
  if (actionType === 'create_task' && out.dueTime && !out.dueDate) {
    throw new Error('dueTime requires a dueDate')
  }

  if (Object.keys(out).length === 0) throw new Error('No supported fields were provided')
  return out
}

/**
 * Validate the effective schedule after merging a patch with the existing task
 * snapshot. A non-null time is only valid when a due date is present, so a
 * time-only update on an undated task is rejected (AI path).
 */
function assertEffectiveSchedule(fields: TaskPatchFields, before: TaskSnapshot | null): void {
  const dueDate = fields.dueDate !== undefined ? fields.dueDate : before?.dueDate ?? null
  const dueTime = fields.dueTime !== undefined ? fields.dueTime : before?.dueTime ?? null
  if (dueTime && !dueDate) throw new Error('dueTime requires a dueDate')
}

function courseLabelFor(courseId: number | null | undefined): string | null {
  if (courseId == null) return null
  const course = getCourse(courseId)
  if (!course) return null
  return course.code ? `${course.code} — ${course.name}` : course.name
}

function buildSummary(actionType: TaskActionType, fields: TaskPatchFields, before: TaskSnapshot | null, courseLabel: string | null): string {
  if (actionType === 'create_space') return `Create Space: ${fields.name} · ${fields.color}`
  if (actionType === 'create_task') {
    const bits = [fields.title ?? 'Untitled']
    if (courseLabel) bits.push(courseLabel)
    if (fields.dueDate) bits.push(fields.dueDate + (fields.dueTime ? ` ${fields.dueTime}` : ''))
    return `Create task: ${bits.join(' · ')}`
  }
  const name = before?.title ?? 'task'
  if (actionType === 'complete_task') {
    return `${fields.completed ? 'Complete' : 'Reopen'} task: ${name}`
  }
  const changes: string[] = []
  for (const key of Object.keys(fields) as (keyof TaskPatchFields)[]) {
    if (key === 'title') changes.push('title')
    else if (key === 'dueDate' || key === 'dueTime') changes.push('schedule')
    else changes.push(key === 'courseId' ? 'Space' : key)
  }
  return `Update task: ${name} (${[...new Set(changes)].join(', ')})`
}

function parseObjectField<T>(raw: string | null, fallback: T): T {
  if (raw == null) return fallback
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as T
  } catch {
    /* fall through */
  }
  return fallback
}

function mapRow(row: ApprovalRow): ApprovalProposal {
  const fields = parseObjectField<TaskPatchFields>(row.fields, {})
  const before = row.before ? parseObjectField<TaskSnapshot | null>(row.before, null) : null
  return {
    id: row.id,
    conversationId: row.conversation_id,
    actionType: row.action_type as TaskActionType,
    status: row.status as ProposalStatus,
    fields,
    before,
    taskId: row.task_id,
    courseLabel: courseLabelFor((fields.courseId ?? before?.courseId) ?? null),
    summary: row.summary,
    error: row.error,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    resolvedAt: row.resolved_at,
    executedTaskId: row.executed_task_id
  }
}

function getRow(id: string): ApprovalRow | undefined {
  return getDb().prepare('SELECT * FROM approvals WHERE id = ?').get(id) as unknown as
    | ApprovalRow
    | undefined
}

/**
 * Proposals belong to a conversation. If that conversation has been deleted,
 * the proposal is an orphan and must never execute, even if a stale id is
 * replayed through IPC.
 */
function conversationStillExists(conversationId: number | null): boolean {
  if (conversationId == null) return true
  const row = getDb()
    .prepare('SELECT 1 AS ok FROM conversations WHERE id = ?')
    .get(conversationId)
  return row !== undefined
}

/** Mark any past-expiry pending proposals as expired. Cheap and idempotent. */
export function expireStaleProposals(now = new Date()): number {
  const result = getDb()
    .prepare("UPDATE approvals SET status = 'expired', resolved_at = ? WHERE status = 'pending' AND expires_at < ?")
    .run(now.toISOString(), now.toISOString())
  return Number(result.changes)
}

export function listProposals(conversationId: number): ApprovalProposal[] {
  expireStaleProposals()
  const rows = getDb()
    .prepare('SELECT * FROM approvals WHERE conversation_id = ? ORDER BY created_at ASC, id ASC')
    .all(conversationId) as unknown as ApprovalRow[]
  return rows.map(mapRow)
}

export function getProposal(id: string): ApprovalProposal | undefined {
  expireStaleProposals()
  const row = getRow(id)
  return row ? mapRow(row) : undefined
}

/** Remove proposals when their conversation is explicitly cleared. */
export function clearProposalsForConversation(conversationId: number): void {
  getDb().prepare('DELETE FROM approvals WHERE conversation_id = ?').run(conversationId)
}

/** Recorded proposal outcome, safe to expose to the model (no credentials/secrets). */
export interface ProposalHistoryItem {
  id: string
  actionType: TaskActionType
  status: ProposalStatus
  taskId: number | null
  executedTaskId: number | null
  summary: string
  error: string | null
  createdAt: string
  resolvedAt: string | null
}

/**
 * Read-only approval history. This is the source of truth for statements about
 * past actions (never the model's memory of earlier tool calls).
 */
export function getApprovalHistory(
  opts: { conversationId?: number | null; limit?: number; status?: string } = {}
): ProposalHistoryItem[] {
  expireStaleProposals()
  const limit = Math.max(1, Math.min(50, Math.floor(opts.limit ?? 20)))
  const clauses: string[] = []
  const params: (string | number)[] = []
  if (opts.conversationId != null) {
    clauses.push('conversation_id = ?')
    params.push(opts.conversationId)
  }
  if (opts.status) {
    clauses.push('status = ?')
    params.push(opts.status)
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const rows = getDb()
    .prepare(`SELECT * FROM approvals ${where} ORDER BY created_at DESC, id DESC LIMIT ?`)
    .all(...params, limit) as unknown as ApprovalRow[]
  return rows.map((r) => ({
    id: r.id,
    actionType: r.action_type as TaskActionType,
    status: r.status as ProposalStatus,
    taskId: r.task_id,
    executedTaskId: r.executed_task_id,
    summary: r.summary,
    error: r.error,
    createdAt: r.created_at,
    resolvedAt: r.resolved_at
  }))
}

/** Compact, factual context block injected into each conversation turn. */
export function formatApprovalHistory(items: ProposalHistoryItem[]): string {
  if (items.length === 0) return ''
  return items
    .map((i) => {
      const target =
        i.executedTaskId != null
          ? `task #${i.executedTaskId}`
          : i.taskId != null
            ? `task #${i.taskId}`
            : i.actionType === 'create_space' ? 'new Space' : 'new task'
      const when = i.resolvedAt ? `${i.createdAt} → ${i.resolvedAt}` : i.createdAt
      return `- [${i.status}] ${i.actionType} ${target} — ${i.summary} (${when})`
    })
    .join('\n')
}

/** Stable, key-order-independent representation of validated fields. */
function canonicalFields(fields: TaskPatchFields): string {
  const sorted: Record<string, unknown> = {}
  for (const key of (Object.keys(fields) as (keyof TaskPatchFields)[]).sort()) {
    sorted[key] = fields[key]
  }
  return JSON.stringify(sorted)
}

function findPendingDuplicate(
  conversationId: number | null,
  actionType: TaskActionType,
  taskId: number | null,
  fields: TaskPatchFields,
  explicitDuplicate: boolean
): ApprovalRow | undefined {
  if (conversationId == null) return undefined
  const rows = getDb()
    .prepare(
      "SELECT * FROM approvals WHERE conversation_id = ? AND action_type = ? AND status = 'pending' AND expires_at >= ? ORDER BY created_at DESC"
    )
    .all(conversationId, actionType, new Date().toISOString()) as unknown as ApprovalRow[]
  const target = canonicalFields(fields)
  return rows.find((r) => {
    if (r.task_id !== taskId) return false
    if (actionType === 'create_task' && (r.explicit_duplicate === 1) !== explicitDuplicate) return false
    try {
      return canonicalFields(JSON.parse(r.fields) as TaskPatchFields) === target
    } catch {
      return false
    }
  })
}

/** Pending creations in every conversation participate in duplicate prevention. */
function hasEquivalentPendingCreation(fields: TaskPatchFields): boolean {
  const rows = getDb().prepare(
    "SELECT fields FROM approvals WHERE action_type = 'create_task' AND status = 'pending' AND expires_at >= ?"
  ).all(new Date().toISOString()) as unknown as { fields: string }[]
  return rows.some(row => {
    try {
      const other = validateFields('create_task', JSON.parse(row.fields))
      return other.title!.trim().toLowerCase() === fields.title!.trim().toLowerCase() &&
        (other.dueDate ?? null) === (fields.dueDate ?? null) &&
        (other.dueTime ?? null) === (fields.dueTime ?? null) &&
        (other.courseId ?? null) === (fields.courseId ?? null)
    } catch { return false }
  })
}

/** Find a manually-created task that is effectively identical to a proposed one. */
export function findEquivalentTaskId(fields: TaskPatchFields): number | null {
  if (!fields.title) return null
  const row = getDb()
    .prepare(
      `SELECT id FROM tasks
       WHERE external_source IS NULL
         AND lower(trim(title)) = lower(trim(?))
         AND IFNULL(due_date, '') = IFNULL(?, '')
         AND IFNULL(due_time, '') = IFNULL(?, '')
         AND IFNULL(course_id, -1) = IFNULL(?, -1)
       ORDER BY id ASC LIMIT 1`
    )
    .get(
      fields.title,
      fields.dueDate ?? null,
      fields.dueTime ?? null,
      fields.courseId ?? null
    ) as unknown as { id: number } | undefined
  return row ? Number(row.id) : null
}

export interface CreateProposalInput {
  conversationId: number | null
  actionType: TaskActionType
  fields: unknown
  taskId?: number | null
  /** The latest user message; the deterministic action-intent gate runs on it. */
  requestText?: string
  /** True when the user explicitly asked for a duplicate/recurring task. */
  explicitDuplicate?: boolean
  /** Exact scope issued by the user-only semantic chat pipeline, never model tool arguments. */
  authorization?: ProposalPermit
}

export function createProposal(input: CreateProposalInput): ApprovalProposal {
  if (!VALID_ACTIONS.has(input.actionType)) {
    throw new Error(`Unsupported action: ${input.actionType}`)
  }

  if (input.actionType === 'create_space' && !input.authorization) throw new Error('Space proposals require user-only authorization')

  const explicitDuplicate =
    input.explicitDuplicate ??
    (input.requestText !== undefined ? hasExplicitDuplicateIntent(input.requestText) : false)

  let before: TaskSnapshot | null = null
  let taskId: number | null = null

  if (input.actionType !== 'create_task' && input.actionType !== 'create_space') {
    if (typeof input.taskId !== 'number' || !Number.isInteger(input.taskId) || input.taskId <= 0) {
      throw new Error('A valid taskId is required for this action')
    }
    const task = tasks.getTask(input.taskId)
    if (!task) throw new Error(`Task ${input.taskId} was not found`)
    if (task.externalSource != null) {
      const source = task.externalSource === 'brightspace' ? 'Brightspace' : 'an imported calendar'
      throw new Error(`This task is managed by ${source} and cannot be changed through AI Actions.`)
    }
    taskId = task.id
    before = snapshot(task)
  }

  if (input.authorization) {
    consumeProposalPermit(input.authorization, {
      conversationId: input.conversationId, actionType: input.actionType,
      taskId, fields: input.fields, explicitDuplicate
    })
  } else if (input.requestText !== undefined && !hasActionIntent(input.requestText) && !explicitDuplicate) {
    throw new Error('No action was requested in the latest message. A recorded clarification is required for confirmation.')
  }

  const fields = validateFields(input.actionType, input.fields, {
    requireTitle: input.actionType === 'create_task'
  })
  assertEffectiveSchedule(fields, before)
  if (input.actionType === 'create_space') assertUniqueSpaceName(fields.name!)

  if (input.actionType === 'create_task' && fields.title === undefined) {
    throw new Error('title is required')
  }

  const duplicate = findPendingDuplicate(input.conversationId, input.actionType, taskId, fields, explicitDuplicate)
  if (duplicate) return mapRow(duplicate)

  if (input.actionType === 'create_task' && !explicitDuplicate) {
    if (hasEquivalentPendingCreation(fields)) {
      throw new Error('An equivalent task already has a pending Approval Card. Review that card before requesting another copy.')
    }
    const existingId = findEquivalentTaskId(fields)
    if (existingId != null) {
      throw new Error(
        `A task like "${fields.title}" already exists (task #${existingId}) on the same date/time. Tell the user it already exists instead of creating a duplicate. Only propose another copy if the user explicitly asks for one.`
      )
    }
  }

  const courseLabel = courseLabelFor((fields.courseId ?? before?.courseId) ?? null)
  const now = new Date()
  const expiresAt = new Date(now.getTime() + PROPOSAL_TTL_MS)
  const id = randomUUID()

  getDb()
    .prepare(
      `INSERT INTO approvals
       (id, conversation_id, action_type, status, fields, before, task_id, summary, created_at, expires_at, explicit_duplicate)
       VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id,
      input.conversationId,
      input.actionType,
      JSON.stringify(fields),
      before ? JSON.stringify(before) : null,
      taskId,
      buildSummary(input.actionType, fields, before, courseLabel),
      now.toISOString(),
      expiresAt.toISOString(),
      explicitDuplicate ? 1 : 0
    )

  return mapRow(getRow(id)!)
}

/** Replace a CREATE card atomically. No task writes; the retired ID can never execute. */
export function revisePendingCreateProposal(
  conversationId: number, id: string, patch: TaskPatchFields, authorization: ProposalPermit
): { proposal: ApprovalProposal; supersededProposal?: ApprovalProposal } {
  consumeProposalPermit(authorization, { conversationId, actionType: 'create_task', taskId: null,
    fields: patch, explicitDuplicate: false, supersedesProposalId: id })
  // Validate the patch as well as the complete merged creation below.
  const changes = validateFields('update_task', patch)
  const db = getDb()
  db.exec('BEGIN IMMEDIATE;')
  try {
    const row = getRow(id)
    if (!row || row.conversation_id !== conversationId || row.action_type !== 'create_task' ||
        row.status !== 'pending' || !isValidTimestamp(row.expires_at) || Date.parse(row.expires_at) <= Date.now()) {
      throw new ProposalConflictError('This Create Task card is no longer pending. Please restate your request.')
    }
    const fields = validateFields('create_task', { ...JSON.parse(row.fields), ...changes })
    assertEffectiveSchedule(fields, null)
    if (canonicalFields(fields) === canonicalFields(JSON.parse(row.fields))) {
      db.exec('COMMIT;')
      return { proposal: mapRow(row) }
    }
    db.prepare("UPDATE approvals SET status = 'rejected', resolved_at = ? WHERE id = ? AND status = 'pending'")
      .run(new Date().toISOString(), id)
    const scope = { conversationId, actionType: 'create_task' as const, taskId: null, fields,
      explicitDuplicate: row.explicit_duplicate === 1 }
    const replacement = createProposal({ ...scope, authorization: issueProposalPermit(scope, authorization.sourceMessageId) })
    db.prepare('UPDATE approvals SET error = ? WHERE id = ?')
      .run(`Superseded by revised Approval Card ${replacement.id}.`, id)
    // Revision does not extend the original approval window.
    db.prepare('UPDATE approvals SET expires_at = ? WHERE id = ?').run(row.expires_at, replacement.id)
    db.exec('COMMIT;')
    return { proposal: mapRow(getRow(replacement.id)!), supersededProposal: mapRow(getRow(id)!) }
  } catch (error) {
    db.exec('ROLLBACK;')
    throw error
  }
}

export function editProposal(id: string, patch: unknown): ApprovalProposal {
  expireStaleProposals()
  const row = getRow(id)
  if (!row) throw new Error('Proposal not found')
  if (row.status !== 'pending') throw new ProposalConflictError('This proposal is no longer pending')
  if (row.expires_at < new Date().toISOString()) throw new ProposalExpiredError('This proposal has expired')

  const actionType = row.action_type as TaskActionType
  if (!VALID_ACTIONS.has(actionType) || !isValidTimestamp(row.expires_at)) {
    throw new Error(CORRUPT_PROPOSAL)
  }

  let existing: TaskPatchFields
  try {
    const parsed: unknown = JSON.parse(row.fields)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid')
    existing = parsed as TaskPatchFields
  } catch {
    throw new Error(CORRUPT_PROPOSAL)
  }
  const mergedRaw: Record<string, unknown> = { ...existing, ...(patch as Record<string, unknown>) }
  const fields = validateFields(actionType, mergedRaw, { requireTitle: actionType === 'create_task' })

  const before = parseObjectField<TaskSnapshot | null>(row.before, null)
  assertEffectiveSchedule(fields, before)
  const summary = buildSummary(
    actionType,
    fields,
    before,
    courseLabelFor((fields.courseId ?? before?.courseId) ?? null)
  )
  getDb()
    .prepare("UPDATE approvals SET fields = ?, summary = ? WHERE id = ? AND status = 'pending'")
    .run(JSON.stringify(fields), summary, id)
  return mapRow(getRow(id)!)
}

export function rejectProposal(id: string): ApprovalProposal {
  expireStaleProposals()
  const row = getRow(id)
  if (!row) throw new Error('Proposal not found')
  if (row.status === 'rejected') return mapRow(row)
  if (row.status !== 'pending') throw new ProposalConflictError('This proposal is no longer pending')
  if (row.expires_at < new Date().toISOString()) {
    getDb().prepare("UPDATE approvals SET status = 'expired', resolved_at = ? WHERE id = ?").run(new Date().toISOString(), id)
    throw new ProposalExpiredError('This proposal has expired')
  }
  getDb()
    .prepare("UPDATE approvals SET status = 'rejected', resolved_at = ? WHERE id = ? AND status = 'pending'")
    .run(new Date().toISOString(), id)
  return mapRow(getRow(id)!)
}

function verifyTask(task: Task, fields: TaskPatchFields): void {
  const checks: [keyof TaskPatchFields, unknown, unknown][] = []
  if (fields.title !== undefined) checks.push(['title', task.title, fields.title])
  if (fields.notes !== undefined) checks.push(['notes', task.notes, fields.notes])
  if (fields.priority !== undefined) checks.push(['priority', task.priority, fields.priority])
  if (fields.category !== undefined) checks.push(['category', task.category, fields.category])
  if (fields.courseId !== undefined) checks.push(['courseId', task.courseId, fields.courseId])
  if (fields.dueDate !== undefined) checks.push(['dueDate', task.dueDate, fields.dueDate])
  if (fields.dueTime !== undefined) checks.push(['dueTime', task.dueTime, fields.dueTime])
  if (fields.completed !== undefined) checks.push(['completed', task.completed, fields.completed])
  for (const [key, actual, expected] of checks) {
    if (actual !== expected) throw new Error(`Verification failed for ${key}`)
  }
}

function isValidTimestamp(value: unknown): boolean {
  return typeof value === 'string' && value.length > 0 && Number.isFinite(Date.parse(value))
}

/** Mark a pending proposal as failed (used for corrupted/unexecutable data). */
function markProposalFailed(id: string, message: string): ApprovalProposal {
  getDb()
    .prepare(
      "UPDATE approvals SET status = 'failed', error = ?, resolved_at = ? WHERE id = ? AND status = 'pending'"
    )
    .run(message, new Date().toISOString(), id)
  return mapRow(getRow(id)!)
}

/**
 * Approve and execute a proposal. This is the ONLY path that writes AI-proposed
 * task changes. All inputs are revalidated here in the main process.
 */
export function approveProposal(id: string, edits?: unknown): ApprovalResult {
  expireStaleProposals()
  const row = getRow(id)
  if (!row) throw new Error('Proposal not found')

  const proposal = mapRow(row)
  if (row.status === 'approved') {
    return { ok: false, proposal, error: 'This proposal was already executed' }
  }
  if (row.status !== 'pending') {
    return { ok: false, proposal, error: 'This proposal is no longer pending' }
  }

  const actionType = row.action_type as TaskActionType
  if (!VALID_ACTIONS.has(actionType) || !isValidTimestamp(row.expires_at)) {
    return {
      ok: false,
      proposal: markProposalFailed(id, CORRUPT_PROPOSAL),
      error: CORRUPT_PROPOSAL
    }
  }
  if (row.expires_at < new Date().toISOString()) {
    getDb().prepare("UPDATE approvals SET status = 'expired', resolved_at = ? WHERE id = ?").run(new Date().toISOString(), id)
    return { ok: false, proposal: mapRow(getRow(id)!), error: 'This proposal has expired' }
  }

  if (!conversationStillExists(row.conversation_id)) {
    getDb()
      .prepare(
        "UPDATE approvals SET status = 'failed', error = ?, resolved_at = ? WHERE id = ? AND status = 'pending'"
      )
      .run('This proposal is no longer available', new Date().toISOString(), id)
    return {
      ok: false,
      proposal: mapRow(getRow(id)!),
      error: 'This proposal is no longer available'
    }
  }

  // Persisted fields must be well-formed JSON. Corruption is never executed:
  // the proposal is failed and a controlled error is returned.
  let rawFields: Record<string, unknown>
  try {
    const parsed: unknown = JSON.parse(row.fields)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid')
    rawFields = parsed as Record<string, unknown>
  } catch {
    return { ok: false, proposal: markProposalFailed(id, CORRUPT_PROPOSAL), error: CORRUPT_PROPOSAL }
  }

  let fields: TaskPatchFields
  try {
    const merged =
      edits === undefined ? rawFields : { ...rawFields, ...(edits as Record<string, unknown>) }
    fields = validateFields(actionType, merged, { requireTitle: actionType === 'create_task' })
  } catch (err) {
    return { ok: false, proposal, error: err instanceof Error ? err.message : 'Invalid proposal' }
  }

  // The frozen snapshot backs stale-update detection. If it is missing, scalar
  // or corrupt we cannot guarantee integrity, so we refuse to execute rather
  // than silently skip the stale-update check.
  const before = row.before ? parseObjectField<TaskSnapshot | null>(row.before, null) : null
  if (actionType !== 'create_task' && actionType !== 'create_space') {
    if (!before || !Number.isInteger(before.id) || typeof before.title !== 'string') {
      return { ok: false, proposal: markProposalFailed(id, CORRUPT_PROPOSAL), error: CORRUPT_PROPOSAL }
    }
  }

  try {
    assertEffectiveSchedule(fields, before)
  } catch (err) {
    return { ok: false, proposal, error: err instanceof Error ? err.message : 'Invalid proposal' }
  }

  const courseLabel = courseLabelFor((fields.courseId ?? before?.courseId) ?? null)
  const executedSummary = buildSummary(actionType, fields, before, courseLabel)

  const db = getDb()
  const now = new Date().toISOString()

  db.exec('BEGIN IMMEDIATE;')
  try {
    const guard = db
      .prepare("UPDATE approvals SET status = 'approved', resolved_at = ? WHERE id = ? AND status = 'pending'")
      .run(now, id)
    if (Number(guard.changes) !== 1) throw new ProposalConflictError('This proposal was already resolved')

    if (actionType === 'create_space') {
      if (row.task_id !== null || row.before !== null) throw new Error(CORRUPT_PROPOSAL)
      const course = createCourse({ name: fields.name!, color: fields.color! })
      if (course.name !== fields.name || course.color !== fields.color) throw new Error('Space verification failed')
      db.prepare('UPDATE approvals SET fields = ?, summary = ? WHERE id = ?')
        .run(JSON.stringify(fields), executedSummary, id)
      db.exec('COMMIT;')
      return { ok: true, proposal: mapRow(getRow(id)!), course }
    }
    let task: Task
    if (actionType === 'create_task') {
      // A task may have been created since the card was prepared (including
      // from another conversation). Check under the same write transaction.
      if (row.explicit_duplicate !== 1 && findEquivalentTaskId(fields) != null) {
        throw new ProposalConflictError('An equivalent task already exists. Request another copy explicitly if you want a duplicate.')
      }
      task = tasks.createTask({
        title: fields.title!,
        notes: fields.notes,
        priority: fields.priority,
        category: fields.category,
        courseId: fields.courseId,
        dueDate: fields.dueDate,
        dueTime: fields.dueTime
      })
    } else {
      const current = tasks.getTask(row.task_id!)
      if (!current) throw new Error('The task no longer exists')
      if (current.externalSource != null) throw new Error('This task is now managed externally and cannot be changed')
      const currentSnap = snapshot(current)
      if (before && !sameSnapshot(before, currentSnap)) {
        throw new ProposalConflictError('This task changed since the proposal was created. Please try again.')
      }
      if (actionType === 'complete_task') {
        task = tasks.setTaskCompleted(current.id, fields.completed ?? false)
      } else {
        task = tasks.updateTask(current.id, {
          title: fields.title,
          notes: fields.notes,
          priority: fields.priority,
          category: fields.category,
          courseId: fields.courseId,
          dueDate: fields.dueDate,
          dueTime: fields.dueTime
        })
      }
      verifyTask(task, fields)
    }

    // Persist the actually-executed fields and summary atomically with the task
    // mutation so the card, history and database always agree.
    db.prepare(
      'UPDATE approvals SET executed_task_id = ?, fields = ?, summary = ? WHERE id = ?'
    ).run(task.id, JSON.stringify(fields), executedSummary, id)
    db.exec('COMMIT;')
    return { ok: true, proposal: mapRow(getRow(id)!), task }
  } catch (err) {
    db.exec('ROLLBACK;')
    if (err instanceof ProposalConflictError) {
      return { ok: false, proposal: mapRow(getRow(id)!), error: err.message }
    }
    const message = err instanceof Error ? err.message : 'Execution failed'
    getDb()
      .prepare("UPDATE approvals SET status = 'failed', error = ?, resolved_at = ? WHERE id = ? AND status = 'pending'")
      .run(message, new Date().toISOString(), id)
    return { ok: false, proposal: mapRow(getRow(id)!), error: message }
  }
}

/** Parse a proposal tool call from the model into a CreateProposalInput. */
export function parseProposalToolArgs(
  toolName: string,
  args: Record<string, unknown>
): CreateProposalInput {
  let actionType: TaskActionType
  if (toolName === 'propose_create_space') actionType = 'create_space'
  else if (toolName === 'propose_create_task') actionType = 'create_task'
  else if (toolName === 'propose_update_task') actionType = 'update_task'
  else if (toolName === 'propose_complete_task') actionType = 'complete_task'
  else throw new Error(`Unknown proposal tool: ${toolName}`)

  const { taskId, ...rest } = args ?? {}
  return {
    conversationId: null,
    actionType,
    fields: rest,
    taskId: typeof taskId === 'number' ? taskId : taskId == null ? null : Number(taskId)
  }
}

export const PROPOSAL_TOOL_NAMES = new Set([
  'propose_create_space',
  'propose_create_task',
  'propose_update_task',
  'propose_complete_task'
])

export function isProposalTool(name: string): boolean {
  return PROPOSAL_TOOL_NAMES.has(name)
}
