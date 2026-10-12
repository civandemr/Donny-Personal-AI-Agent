import { useMemo } from 'react'
import type { Course, Task } from '@shared/types'
import { useStore } from '../store'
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

  const courseById = useMemo(() => {
    const map = new Map<number, Course>()
    for (const c of courses) map.set(c.id, c)
    return map
  }, [courses])

  if (tasks.length === 0) {
    return <EmptyState title={emptyTitle} hint={emptyHint} />
  }

  return (
    <div className="space-y-0.5">
      {tasks.map((task) => (
        <TaskRow
          key={task.id}
          task={task}
          course={task.courseId ? courseById.get(task.courseId) : undefined}
          onToggle={onToggle}
          onEdit={onEdit}
          onDelete={onDelete}
          showCourse={showCourse}
          showPriority={showPriority}
        />
      ))}
    </div>
  )
}
