import { useMemo } from 'react'
import type { Course } from '@shared/types'
import { useStore } from '../store'
import { Button, EmptyState } from '../components/ui'
import { PlusIcon, PencilIcon, TrashIcon } from '../components/Icon'

interface CoursesViewProps {
  onEdit: (course: Course) => void
  onDelete: (course: Course) => void
  onNew: () => void
}

export function CoursesView({ onEdit, onDelete, onNew }: CoursesViewProps) {
  const { courses, tasks } = useStore()

  const counts = useMemo(() => {
    const map = new Map<number, { total: number; open: number }>()
    for (const t of tasks) {
      if (t.courseId == null) continue
      const entry = map.get(t.courseId) ?? { total: 0, open: 0 }
      entry.total += 1
      if (!t.completed) entry.open += 1
      map.set(t.courseId, entry)
    }
    return map
  }, [tasks])

  return (
    <div className="h-full overflow-y-auto p-5">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-[15px] font-semibold text-ink">Spaces</h2>
        <Button variant="primary" size="sm" onClick={onNew}>
          <PlusIcon width={13} height={13} />
          New space
        </Button>
      </div>

      {courses.length === 0 ? (
        <EmptyState title="No spaces" hint="Add a Space to organize your tasks" />
      ) : (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {courses.map((course) => {
            const c = counts.get(course.id) ?? { total: 0, open: 0 }
            return (
              <div
                key={course.id}
                className="group flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-3.5 transition-colors hover:border-line-strong"
              >
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[11px] font-bold"
                  style={{ backgroundColor: `${course.color}22`, color: course.color }}
                >
                  {(course.code || course.name).slice(0, 2)}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-ink">{course.name}</p>
                  <p className="truncate text-[11px] text-ink-3">
                    {course.code || course.name}
                    {course.instructor ? ` · ${course.instructor}` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-0.5">
                  <span className="tabular text-[11px] font-medium text-ink-2">
                    {c.open} open
                  </span>
                  <span className="tabular text-[10px] text-ink-3">{c.total} total</span>
                </div>
                <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                  <button
                    type="button"
                    title="Edit space"
                    onClick={() => onEdit(course)}
                    className="rounded-md p-1 text-ink-3 transition-colors hover:bg-white/[0.08] hover:text-ink"
                  >
                    <PencilIcon width={13} height={13} />
                  </button>
                  <button
                    type="button"
                    title="Delete space"
                    onClick={() => onDelete(course)}
                    className="rounded-md p-1 text-ink-3 transition-colors hover:bg-[#f87171]/[0.12] hover:text-[#f87171]"
                  >
                    <TrashIcon width={13} height={13} />
                  </button>
                </div>
                <details className="w-full text-[12px] text-ink-2">
                  <summary className="cursor-pointer">View tasks ({c.total})</summary>
                  <ul className="mt-2 space-y-1">
                    {tasks.filter(t => t.courseId === course.id).map(t => (
                      <li key={t.id}>{t.title} · {t.completed ? 'Completed' : 'Open'} · {t.category === 'academic' ? 'Academic' : 'Personal'}</li>
                    ))}
                  </ul>
                </details>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
