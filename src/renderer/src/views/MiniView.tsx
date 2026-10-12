import { useMemo } from 'react'
import type { Task } from '@shared/types'
import { useStore } from '../store'
import { formatFullDate } from '../lib/date'
import {
  overdueTasks,
  dueTodayTasks,
  upcomingTasks,
  urgentTasks,
  compareDue,
  todayProgress
} from '../lib/tasks'
import { QuickAdd } from '../components/QuickAdd'
import { TaskList } from '../components/TaskList'
import { SectionHeader, ProgressBar } from '../components/ui'

interface MiniViewProps {
  onEdit: (task: Task) => void
  onDelete: (task: Task) => void
}

export function MiniView({ onEdit, onDelete }: MiniViewProps) {
  const { tasks, toggleTask } = useStore()

  const overdue = useMemo(() => overdueTasks(tasks), [tasks])
  const today = useMemo(() => dueTodayTasks(tasks), [tasks])
  const urgent = useMemo(() => urgentTasks(tasks), [tasks])
  const upcoming = useMemo(() => upcomingTasks(tasks), [tasks])
  const progress = todayProgress(tasks)

  const upNext = useMemo(
    () => [...today, ...upcoming].sort(compareDue).slice(0, overdue.length > 0 ? 2 : 3),
    [today, upcoming, overdue.length]
  )

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="space-y-2 px-4 pt-3">
        <div>
          <p className="text-[15px] font-semibold tracking-tight text-ink">
            {formatFullDate(new Date())}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-3">
            <span className="tabular font-medium text-ink-2">{today.length}</span> task
            {today.length === 1 ? '' : 's'} today
            {overdue.length > 0 && (
              <>
                {' '}
                · <span className="font-medium text-[#f87171]">{overdue.length} overdue</span>
              </>
            )}
            {urgent.length > 0 && (
              <>
                {' '}
                · <span className="font-medium text-[#fbbf24]">{urgent.length} urgent</span>
              </>
            )}
          </p>
        </div>
        <ProgressBar value={progress.percent} />
      </div>

      <div className="mt-2 flex-1 overflow-y-auto px-2">
        {overdue.length > 0 && (
          <>
            <div className="mb-1">
              <SectionHeader title="Overdue" count={overdue.length} />
            </div>
            <TaskList
              tasks={overdue.slice(0, 2)}
              onToggle={toggleTask}
              onEdit={onEdit}
              onDelete={onDelete}
              showPriority={false}
              emptyTitle=""
            />
          </>
        )}

        <div className="mb-1 mt-1">
          <SectionHeader title="Up next" count={today.length + upcoming.length} />
        </div>
        <TaskList
          tasks={upNext}
          onToggle={toggleTask}
          onEdit={onEdit}
          onDelete={onDelete}
          emptyTitle="Nothing due"
          emptyHint="Add a task below"
          showPriority={false}
        />
      </div>

      <div className="shrink-0 px-3 pb-3 pt-1">
        <QuickAdd compact />
      </div>
    </div>
  )
}
