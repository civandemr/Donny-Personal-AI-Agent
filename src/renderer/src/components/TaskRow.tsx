import { useRef } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react'
import type { Task, Course, Priority } from '@shared/types'
import { dueTone as dueToneOf, relativeDueLabel, formatShortDate, formatTime12h } from '../lib/date'
import { Checkbox, Dot } from './ui'
import { PencilIcon, TrashIcon } from './Icon'

export const PRIORITY_COLORS: Record<Priority, string> = {
  urgent: '#f87171',
  high: '#fb923c',
  medium: '#fbbf24',
  low: '#94a3b8'
}

const DUE_TONE_COLORS: Record<'overdue' | 'soon' | 'future' | 'none', string> = {
  overdue: '#f87171',
  soon: '#fbbf24',
  future: '#9c9ca9',
  none: '#64646f'
}

const TOGGLE_GUARD_MS = 300

interface TaskRowProps {
  task: Task
  course?: Course
  onToggle: (id: number, completed: boolean) => void
  onEdit: (task: Task) => void
  onDelete: (task: Task) => void
  selected?: boolean
  onSelect?: (id: number | null) => void
  showCourse?: boolean
  showPriority?: boolean
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest('button, a, input, textarea, select, [role="checkbox"]') !== null
  )
}

export function TaskRow({
  task,
  course,
  onToggle,
  onEdit,
  onDelete,
  selected = false,
  onSelect,
  showCourse = true,
  showPriority = true
}: TaskRowProps) {
  const tone = task.completed ? undefined : course?.color ?? 'var(--color-accent)'
  const dueTone = task.dueDate && !task.completed ? dueToneOf(task.dueDate) : 'none'
  const lastToggle = useRef(0)

  const selectSelf = (): void => onSelect?.(selected ? null : task.id)

  const requestToggle = (completed: boolean): void => {
    const now = Date.now()
    if (now - lastToggle.current < TOGGLE_GUARD_MS) return
    lastToggle.current = now
    onToggle(task.id, completed)
  }

  const handleRowClick = (event: ReactMouseEvent<HTMLDivElement>): void => {
    if (event.detail > 1 || isInteractiveTarget(event.target)) return
    selectSelf()
  }

  const handleDoubleClick = (event: ReactMouseEvent<HTMLDivElement>): void => {
    if (isInteractiveTarget(event.target)) return
    onSelect?.(null)
    onEdit(task)
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.target !== event.currentTarget) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      selectSelf()
    } else if (event.key === 'Escape' && selected) {
      event.preventDefault()
      onSelect?.(null)
    }
  }

  return (
    <div
      data-task-row
      data-task-id={task.id}
      data-selected={selected ? 'true' : 'false'}
      role="group"
      aria-label={`${task.title}${task.completed ? ', completed' : ''}`}
      tabIndex={0}
      onClick={handleRowClick}
      onDoubleClick={handleDoubleClick}
      onKeyDown={handleKeyDown}
      className={`task-row group relative flex items-start gap-2 rounded-xl px-2 py-2 ${
        selected ? 'is-selected' : ''
      }`}
    >
      <div className="-ml-2 flex shrink-0 items-center justify-center">
        <Checkbox
          checked={task.completed}
          onChange={requestToggle}
          tone={tone}
          size={18}
          hitSize={44}
          aria-label={task.completed ? `Reopen ${task.title}` : `Complete ${task.title}`}
        />
      </div>

      <div className="min-w-0 flex-1 pr-16">
        <p
          className={`truncate text-[13px] leading-[18px] transition-colors ${
            task.completed ? 'text-ink-3 line-through' : 'text-ink'
          }`}
        >
          {task.title}
        </p>

        {(task.dueDate || task.courseId || task.priority) && (
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            {task.dueDate && (
              <span
                className="tabular inline-flex items-center gap-1 rounded-md px-1.5 py-px text-[10px] font-medium"
                style={{
                  color: DUE_TONE_COLORS[dueTone],
                  backgroundColor:
                    dueTone === 'overdue'
                      ? 'rgba(248,113,113,0.12)'
                      : dueTone === 'soon'
                        ? 'rgba(251,191,36,0.12)'
                        : 'rgba(255,255,255,0.05)'
                }}
              >
                {dueTone === 'future' ? formatShortDate(task.dueDate) : relativeDueLabel(task.dueDate)}
                {task.dueTime && (
                  <span className="opacity-80">· {formatTime12h(task.dueTime)}</span>
                )}
              </span>
            )}

            {task.externalSource && (
              <span className="inline-flex items-center rounded-md bg-white/[0.06] px-1.5 py-px text-[9px] font-semibold uppercase tracking-wide text-ink-3">
                {task.externalSource === 'brightspace' ? 'D2L' : 'ICS'}
              </span>
            )}

            {showCourse && course && (
              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-ink-2">
                <Dot color={course.color} size={6} />
                {course.code || course.name}
              </span>
            )}

            {showPriority && task.priority !== 'medium' && (
              <span className="inline-flex items-center gap-1 text-[10px] text-ink-3">
                <Dot color={PRIORITY_COLORS[task.priority]} size={6} />
                <span className="capitalize">{task.priority}</span>
              </span>
            )}
          </div>
        )}
      </div>

      <div
        className={`absolute right-1 top-1/2 flex -translate-y-1/2 items-center gap-0.5 transition-opacity duration-150 ${
          selected
            ? 'opacity-100'
            : 'pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100'
        }`}
      >
        <button
          type="button"
          aria-label={`Edit ${task.title}`}
          title="Edit task"
          onClick={(e) => {
            e.stopPropagation()
            onSelect?.(null)
            onEdit(task)
          }}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-white/[0.08] hover:text-ink"
        >
          <PencilIcon width={13} height={13} />
        </button>

        <button
          type="button"
          aria-label={`Delete ${task.title}`}
          title="Delete task"
          onClick={(e) => {
            e.stopPropagation()
            onDelete(task)
          }}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-[#f87171]/[0.12] hover:text-[#f87171]"
        >
          <TrashIcon width={13} height={13} />
        </button>
      </div>
    </div>
  )
}
