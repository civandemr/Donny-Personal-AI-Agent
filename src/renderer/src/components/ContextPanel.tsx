import { useMemo } from 'react'
import { useStore } from '../store'
import { PRIORITY_LABELS, compareDue, upcomingTasks, dueTodayTasks } from '../lib/tasks'
import { relativeDueLabel, formatTime12h } from '../lib/date'
import { PRIORITY_COLORS } from './TaskRow'
import { BookIcon, InfoIcon, XIcon } from './Icon'

/** Read-only workspace context for Focus. No mutation without approval. */
export function ContextPanel({ onClose }: { onClose?: () => void }) {
  const { tasks, courses } = useStore()

  const related = useMemo(
    () => [...dueTodayTasks(tasks), ...upcomingTasks(tasks)].sort(compareDue).slice(0, 4),
    [tasks]
  )
  const next = related[0]
  const nextCourse = next?.courseId != null ? courses.find((c) => c.id === next.courseId) : undefined

  return (
    <aside className="donny-context" aria-label="Conversation context">
      <div className="flex items-center justify-between">
        <h2 className="text-[13px] font-medium text-text-primary">In context</h2>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close context"
            className="flex h-6 w-6 items-center justify-center rounded-md text-text-muted hover:bg-interaction-hover hover:text-text-primary"
          >
            <XIcon width={14} height={14} />
          </button>
        )}
      </div>
      <p className="mt-0.5 text-[11px] text-text-muted">From your Donny workspace</p>

      <div className="donny-context-space">
        <span className="donny-context-space-icon">
          <BookIcon width={15} height={15} />
        </span>
        <div className="min-w-0">
          <strong className="block truncate text-label text-text-primary">
            {nextCourse ? (nextCourse.code || nextCourse.name) : 'Your work'}
          </strong>
          <small className="block truncate text-[11px] text-text-muted">
            {nextCourse ? nextCourse.name : 'All spaces & personal tasks'}
          </small>
        </div>
      </div>

      <div className="donny-context-section">
        <h3>Related tasks</h3>
        <span>{related.length}</span>
      </div>

      {related.length === 0 ? (
        <p className="text-[11px] text-text-muted">Nothing due. A little room to breathe.</p>
      ) : (
        <ul className="space-y-3">
          {related.map((task) => {
            const course = task.courseId != null ? courses.find((c) => c.id === task.courseId) : undefined
            return (
              <li key={task.id} className="flex gap-2.5">
                <span
                  className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: PRIORITY_COLORS[task.priority] }}
                />
                <div className="min-w-0">
                  <p className={`truncate text-[12px] ${task.completed ? 'text-text-muted line-through' : 'text-text-primary'}`}>
                    {task.title}
                  </p>
                  <p className="truncate text-[11px] text-text-muted">
                    {course ? `${course.code || course.name} · ` : ''}
                    {task.dueDate ? relativeDueLabel(task.dueDate) : 'No date'}
                    {task.dueTime ? ` · ${formatTime12h(task.dueTime)}` : ''}
                  </p>
                  <span className="text-[10px]" style={{ color: PRIORITY_COLORS[task.priority] }}>
                    {PRIORITY_LABELS[task.priority]} priority
                  </span>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <div className="donny-context-bottom">
        <InfoIcon width={13} height={13} />
        <span>Context helps Donny answer. Tasks change only after approval.</span>
      </div>
    </aside>
  )
}
