import { useMemo } from 'react'
import type { Task } from '@shared/types'
import { useStore } from '../store'
import { Calendar } from '../components/Calendar'
import { TaskList } from '../components/TaskList'
import { PlusCircleIcon } from '../components/Icon'
import { parseISODate, formatFullDate, todayISO } from '../lib/date'
import { tasksForDate } from '../lib/tasks'

interface CalendarViewProps {
  selectedDate: string
  onSelectDate: (iso: string) => void
  onEdit: (task: Task) => void
  onDelete: (task: Task) => void
  onNewTask: (dueDate?: string | null) => void
}

export function CalendarView({
  selectedDate,
  onSelectDate,
  onEdit,
  onDelete,
  onNewTask
}: CalendarViewProps) {
  const { tasks, courses, toggleTask } = useStore()

  const dayTasks = useMemo(() => tasksForDate(tasks, selectedDate), [tasks, selectedDate])
  const isToday = selectedDate === todayISO()
  const isPast = selectedDate < todayISO()

  return (
    <div className="grid h-full grid-cols-1 gap-5 overflow-hidden p-5 lg:grid-cols-[1fr_300px]">
      <div className="donny-cal-card min-h-0 overflow-y-auto rounded-2xl border border-line bg-surface p-4">
        <Calendar
          tasks={tasks}
          courses={courses}
          selectedDate={selectedDate}
          onSelectDate={onSelectDate}
        />
      </div>

      <div className="donny-cal-panel flex min-h-0 flex-col overflow-y-auto rounded-2xl border border-line bg-surface p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-[13px] font-semibold text-ink">
            {isToday ? 'Today' : formatFullDate(parseISODate(selectedDate))}
          </h3>
          <button
            type="button"
            onClick={() => onNewTask(isPast ? null : selectedDate)}
            className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-accent transition-colors hover:bg-accent-soft"
          >
            <PlusCircleIcon width={13} height={13} />
            Add
          </button>
        </div>

        <div className="mt-1 text-[11px] text-ink-3">
          {dayTasks.length === 0
            ? 'No tasks on this day'
            : `${dayTasks.length} task${dayTasks.length === 1 ? '' : 's'}`}
        </div>

        <div className="donny-cal-tasks mt-2 flex-1">
          <TaskList
            tasks={dayTasks}
            onToggle={toggleTask}
            onEdit={onEdit}
            onDelete={onDelete}
            emptyTitle="Nothing scheduled"
          />
        </div>
      </div>
    </div>
  )
}
