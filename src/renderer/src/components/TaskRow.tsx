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

interface TaskRowProps {
  task: Task
  course?: Course
  onToggle: (id: number, completed: boolean) => void
  onEdit: (task: Task) => void
  onDelete: (task: Task) => void
  showCourse?: boolean
  showPriority?: boolean
}

export function TaskRow({
  task,
  course,
  onToggle,
  onEdit,
  onDelete,
  showCourse = true,
  showPriority = true
}: TaskRowProps) {
  const tone = task.completed ? undefined : course?.color ?? 'var(--color-accent)'
  const dueTone = task.dueDate && !task.completed ? dueToneOf(task.dueDate) : 'none'

  return (
    <div
      className="group flex items-start gap-2.5 rounded-xl px-2 py-2 transition-colors hover:bg-white/[0.04]"
      onClick={() => onEdit(task)}
    >
      <div className="mt-px pt-px">
        <Checkbox checked={task.completed} onChange={(c) => onToggle(task.id, c)} tone={tone} />
      </div>

      <div className="min-w-0 flex-1">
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

      <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
        <button
          type="button"
          title="Edit task"
          onClick={(e) => {
            e.stopPropagation()
            onEdit(task)
          }}
          className="rounded-md p-1 text-ink-3 transition-colors hover:bg-white/[0.08] hover:text-ink"
        >
          <PencilIcon width={13} height={13} />
        </button>
        <button
          type="button"
          title="Delete task"
          onClick={(e) => {
            e.stopPropagation()
            onDelete(task)
          }}
          className="rounded-md p-1 text-ink-3 transition-colors hover:bg-[#f87171]/[0.12] hover:text-[#f87171]"
        >
          <TrashIcon width={13} height={13} />
        </button>
      </div>
    </div>
  )
}
