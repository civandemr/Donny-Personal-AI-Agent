import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { Course, Task } from '@shared/types'
import { useStore } from '../store'
import {
  getSelectedTaskId,
  setSelectedTaskId,
  subscribeTaskSelection
} from '../lib/taskSelection'
import { TaskRow } from './TaskRow'
import { EmptyState } from './ui'

interface TaskListProps {
  tasks: Task[]
  onToggle: (id: number, completed: boolean) => void
  onEdit: (task: Task) => void
  onDelete: (task: Task) => void
  emptyTitle?: string
  emptyHint?: string
  showCourse?: boolean
  showPriority?: boolean
}

export function TaskList({
  tasks,
  onToggle,
  onEdit,
  onDelete,
  emptyTitle = 'No tasks',
  emptyHint,
  showCourse = true,
  showPriority = true
}: TaskListProps) {
  const { courses } = useStore()
  const listRef = useRef<HTMLDivElement>(null)
  const selectedTaskId = useSyncExternalStore(
    subscribeTaskSelection,
    getSelectedTaskId,
    getSelectedTaskId
  )

  const courseById = useMemo(() => {
    const map = new Map<number, Course>()
    for (const c of courses) map.set(c.id, c)
    return map
  }, [courses])

  const onSelect = useCallback((id: number | null) => {
    setSelectedTaskId(id)
  }, [])

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Escape' && selectedTaskId !== null) {
        event.stopPropagation()
        setSelectedTaskId(null)
        return
      }

      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      const current = (event.target as HTMLElement).closest<HTMLElement>('[data-task-row]')
      if (!current) return
      const rows = Array.from(
        listRef.current?.querySelectorAll<HTMLElement>('[data-task-row]') ?? []
      )
      const next = rows[rows.indexOf(current) + (event.key === 'ArrowDown' ? 1 : -1)]
      if (next) {
        event.preventDefault()
        next.focus()
      }
    },
    [selectedTaskId]
  )

  if (tasks.length === 0) {
    return <EmptyState title={emptyTitle} hint={emptyHint} />
  }

  return (
    <div ref={listRef} className="space-y-0.5" onKeyDown={handleKeyDown}>
      {tasks.map((task) => (
        <TaskRow
          key={task.id}
          task={task}
          course={task.courseId ? courseById.get(task.courseId) : undefined}
          onToggle={onToggle}
          onEdit={onEdit}
          onDelete={onDelete}
          selected={selectedTaskId === task.id}
          onSelect={onSelect}
          showCourse={showCourse}
          showPriority={showPriority}
        />
      ))}
    </div>
  )
}
