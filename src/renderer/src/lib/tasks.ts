import type { Task } from '@shared/types'
import { parseISODate, todayISO } from './date'

export const PRIORITY_LABELS: Record<Task['priority'], string> = {
  urgent: 'Urgent',
  high: 'High',
  medium: 'Medium',
  low: 'Low'
}

export const COURSE_COLORS = [
  '#818cf8',
  '#38bdf8',
  '#34d399',
  '#fbbf24',
  '#fb7185',
  '#a78bfa',
  '#2dd4bf',
  '#e879f9',
  '#f97316',
  '#4ade80'
]

export function isOverdue(task: Task): boolean {
  return !task.completed && !!task.dueDate && task.dueDate < todayISO()
}

export function isDueToday(task: Task): boolean {
  return !task.completed && task.dueDate === todayISO()
}

export function isImported(task: Task): boolean {
  return task.externalSource != null
}

export function isPastDue(task: Task): boolean {
  return !!task.dueDate && task.dueDate < todayISO()
}

export function isTodayDue(task: Task): boolean {
  return task.dueDate === todayISO()
}

/** Incomplete tasks due exactly today (local date). Overdue is NOT included. */
export function dueTodayTasks(tasks: Task[]): Task[] {
  return tasks.filter(isDueToday).sort(compareDue)
}

/** All tasks (completed or not) due exactly today, for progress. */
export function allDueTodayTasks(tasks: Task[]): Task[] {
  return tasks.filter(isTodayDue).sort(compareDue)
}

/** Incomplete, manually created tasks with past due dates. Imported history is excluded. */
export function overdueTasks(tasks: Task[]): Task[] {
  return tasks.filter((t) => isOverdue(t) && !isImported(t)).sort(compareDue)
}

/** Future incomplete tasks, chronological (nearest first). */
export function upcomingTasks(tasks: Task[], limit?: number): Task[] {
  const today = todayISO()
  const list = tasks
    .filter((t) => !t.completed && t.dueDate && t.dueDate > today)
    .sort(compareDue)
  return limit ? list.slice(0, limit) : list
}

/** Historical imported (Brightspace) events whose due date has passed, newest first. */
export function pastImportedTasks(tasks: Task[]): Task[] {
  return tasks.filter((t) => isImported(t) && isPastDue(t)).sort((a, b) => compareDue(b, a))
}

/** Tasks for the main dashboard (excludes historical imported events). */
export function dashboardTasks(tasks: Task[]): Task[] {
  return tasks.filter((t) => !(isImported(t) && isPastDue(t)))
}

/** Progress for the current day only; never affected by historical imports. */
export function todayProgress(tasks: Task[]): { completed: number; total: number; percent: number } {
  const todays = tasks.filter(isTodayDue)
  const completed = todays.filter((t) => t.completed).length
  const total = todays.length
  return { completed, total, percent: total === 0 ? 0 : Math.round((completed / total) * 100) }
}

export function urgentTasks(tasks: Task[]): Task[] {
  return tasks.filter((t) => !t.completed && t.priority === 'urgent')
}

export function tasksForDate(tasks: Task[], iso: string): Task[] {
  return tasks.filter((t) => t.dueDate === iso)
}

export function sortByDue(tasks: Task[]): Task[] {
  return [...tasks].sort(compareDue)
}

function dueValue(t: Task): string {
  if (!t.dueDate) return ''
  return `${t.dueDate}T${t.dueTime ?? '99:99'}`
}

export function compareDue(a: Task, b: Task): number {
  const av = dueValue(a)
  const bv = dueValue(b)
  if (!av && !bv) return 0
  if (!av) return 1
  if (!bv) return -1
  return av < bv ? -1 : av > bv ? 1 : 0
}

export function countDueWithin(tasks: Task[], days: number): number {
  const today = parseISODate(todayISO())
  const end = new Date(today)
  end.setDate(end.getDate() + days)
  const endISO = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(
    end.getDate()
  ).padStart(2, '0')}`
  return tasks.filter((t) => !t.completed && t.dueDate && t.dueDate <= endISO).length
}
