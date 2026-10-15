import { SPACE_COPY } from '../../../shared/spaces'
import type { ApprovalProposal, Category, Priority, TaskPatchFields } from '../../../shared/types'

/**
 * Pure presentation logic for the approval card.
 *
 * Guarantees the card shows EVERY executable change in `proposal.fields`
 * (including courseId and completion status) with human-readable old → new
 * values. Kept free of React so it can be unit-tested directly.
 */

export interface ApprovalChangeRow {
  key: 'name' | 'color' | 'title' | 'dueDate' | 'dueTime' | 'priority' | 'category' | 'courseId' | 'notes' | 'completed'
  label: string
  from: string
  to: string
}

export type CourseLabeler = (courseId: number | null | undefined) => string | null

const PRIORITY_LABEL: Record<Priority, string> = {
  urgent: 'Urgent',
  high: 'High',
  medium: 'Medium',
  low: 'Low'
}

const CATEGORY_LABEL: Record<Category, string> = {
  academic: 'Academic',
  personal: 'Personal'
}

const NOT_SET = 'Not set'
const NO_COURSE = SPACE_COPY.unassigned
const NO_NOTES = '—'

function courseText(courseId: number | null | undefined, labeler: CourseLabeler): string {
  if (courseId == null) return NO_COURSE
  return labeler(courseId) ?? `Space #${courseId}`
}

function dateText(value: string | null | undefined): string {
  return value ?? NOT_SET
}

function timeText(value: string | null | undefined): string {
  return value ?? NOT_SET
}

function priorityText(value: Priority): string {
  return PRIORITY_LABEL[value] ?? String(value)
}

function categoryText(value: Category): string {
  return CATEGORY_LABEL[value] ?? String(value)
}

/**
 * Build the editable draft for a proposal. Only fields valid for the action
 * type are included: completion proposals expose ONLY `completed`, so saving or
 * approving can never submit fields the action type rejects.
 */
export function buildEditDraft(proposal: ApprovalProposal): TaskPatchFields {
  const { actionType, fields, before } = proposal

  if (actionType === 'create_space') return { name: fields.name, color: fields.color }
  if (actionType === 'create_task') return { ...fields }

  if (actionType === 'complete_task') {
    return { completed: fields.completed ?? before?.completed ?? false }
  }

  return {
    title: fields.title ?? before?.title,
    dueDate: fields.dueDate !== undefined ? fields.dueDate : before?.dueDate ?? null,
    dueTime: fields.dueTime !== undefined ? fields.dueTime : before?.dueTime ?? null,
    priority: fields.priority ?? before?.priority,
    category: fields.category ?? before?.category,
    courseId: fields.courseId !== undefined ? fields.courseId : before?.courseId ?? null,
    notes: fields.notes ?? before?.notes
  }
}

/**
 * Rows for an update/complete proposal: only fields that actually change are
 * shown, each with its before → after values.
 */
export function approvalChangeRows(
  proposal: ApprovalProposal,
  labeler: CourseLabeler
): ApprovalChangeRow[] {
  const { actionType, fields, before } = proposal

  if (actionType === 'create_space') return [
    { key: 'name', label: 'Name', from: '', to: fields.name ?? '' },
    { key: 'color', label: 'Color', from: '', to: fields.color ?? '' }
  ]
  if (actionType === 'create_task') {
    const rows: ApprovalChangeRow[] = [{ key: 'title', label: 'Title', from: '', to: fields.title ?? '' }]
    if (fields.dueDate !== undefined) {
      rows.push({ key: 'dueDate', label: 'Date', from: '', to: dateText(fields.dueDate) })
    }
    if (fields.dueTime !== undefined) {
      rows.push({ key: 'dueTime', label: 'Time', from: '', to: timeText(fields.dueTime) })
    }
    if (fields.priority !== undefined) {
      rows.push({ key: 'priority', label: 'Priority', from: '', to: priorityText(fields.priority) })
    }
    if (fields.category !== undefined) {
      rows.push({ key: 'category', label: 'Category', from: '', to: categoryText(fields.category) })
    }
    if (fields.courseId !== undefined) {
      rows.push({ key: 'courseId', label: 'Space', from: '', to: courseText(fields.courseId, labeler) })
    }
    if (fields.notes !== undefined) {
      rows.push({ key: 'notes', label: 'Notes', from: '', to: fields.notes || NO_NOTES })
    }
    return rows
  }

  if (!before) return []

  const rows: ApprovalChangeRow[] = []

  if (actionType === 'complete_task') {
    const from = before.completed ? 'Completed' : 'Reopened (not completed)'
    const to = fields.completed ? 'Completed' : 'Reopened (not completed)'
    rows.push({ key: 'completed', label: 'Status', from, to })
    return rows
  }

  if (fields.title !== undefined && fields.title !== before.title) {
    rows.push({ key: 'title', label: 'Title', from: before.title, to: fields.title })
  }
  if (fields.dueDate !== undefined && (fields.dueDate ?? null) !== before.dueDate) {
    rows.push({
      key: 'dueDate',
      label: 'Date',
      from: dateText(before.dueDate),
      to: dateText(fields.dueDate)
    })
  }
  if (fields.dueTime !== undefined && (fields.dueTime ?? null) !== before.dueTime) {
    rows.push({
      key: 'dueTime',
      label: 'Time',
      from: timeText(before.dueTime),
      to: timeText(fields.dueTime)
    })
  }
  if (fields.priority !== undefined && fields.priority !== before.priority) {
    rows.push({
      key: 'priority',
      label: 'Priority',
      from: priorityText(before.priority),
      to: priorityText(fields.priority)
    })
  }
  if (fields.category !== undefined && fields.category !== before.category) {
    rows.push({
      key: 'category',
      label: 'Category',
      from: categoryText(before.category),
      to: categoryText(fields.category)
    })
  }
  if (fields.courseId !== undefined && (fields.courseId ?? null) !== before.courseId) {
    rows.push({
      key: 'courseId',
      label: 'Space',
      from: courseText(before.courseId, labeler),
      to: courseText(fields.courseId, labeler)
    })
  }
  if (fields.notes !== undefined && fields.notes !== before.notes) {
    rows.push({
      key: 'notes',
      label: 'Notes',
      from: before.notes || NO_NOTES,
      to: fields.notes || NO_NOTES
    })
  }
  if (fields.completed !== undefined && fields.completed !== before.completed) {
    rows.push({
      key: 'completed',
      label: 'Status',
      from: before.completed ? 'Completed' : 'Reopened',
      to: fields.completed ? 'Completed' : 'Reopened'
    })
  }

  return rows
}
