import { useMemo, useState } from 'react'
import type { Task } from '@shared/types'
import { useStore } from '../store'
import { formatFullDate } from '../lib/date'
import { overdueTasks, dueTodayTasks, upcomingTasks, todayProgress } from '../lib/tasks'
import { QuickAdd } from '../components/QuickAdd'
import { TaskList } from '../components/TaskList'
import { WeekStrip } from '../components/WeekStrip'
import { QuickAccessRow } from '../components/QuickAccess'
import { SectionHeader, ProgressBar, Dot } from '../components/ui'

type Filter = 'all' | 'personal' | number

interface MediumViewProps {
  selectedDate: string
  onSelectDate: (iso: string) => void
  onEdit: (task: Task) => void
  onDelete: (task: Task) => void
}

export function MediumView({ selectedDate, onSelectDate, onEdit, onDelete }: MediumViewProps) {
  const { tasks, courses, toggleTask } = useStore()
  const [filter, setFilter] = useState<Filter>('all')

  const applyFilter = (list: Task[]): Task[] => {
    if (filter === 'all') return list
    if (filter === 'personal') return list.filter((t) => t.category === 'personal')
    return list.filter((t) => t.courseId === filter)
  }

  const overdue = useMemo(() => applyFilter(overdueTasks(tasks)), [tasks, filter])
  const today = useMemo(() => applyFilter(dueTodayTasks(tasks)), [tasks, filter])
  const upcoming = useMemo(() => applyFilter(upcomingTasks(tasks, 12)), [tasks, filter])

  const progress = todayProgress(tasks)

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex items-start justify-between px-4 pt-3">
        <div>
          <p className="text-[15px] font-semibold tracking-tight text-ink">
            {formatFullDate(new Date())}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-3">
            <span className="tabular font-medium text-ink-2">{today.length}</span> due today
            {overdue.length > 0 && (
              <>
                {' '}
                · <span className="font-medium text-[#f87171]">{overdue.length} overdue</span>
              </>
            )}
          </p>
        </div>
        <div className="flex items-center gap-3 pt-1">
          <QuickAccessRow />
          <div className="flex w-32 items-center gap-2">
            <ProgressBar value={progress.percent} />
            <span className="tabular text-[11px] font-medium text-ink-2">{progress.percent}%</span>
          </div>
        </div>
      </div>

      <div className="px-4 pt-3">
        <WeekStrip tasks={tasks} selectedDate={selectedDate} onSelectDate={onSelectDate} />
      </div>

      <div className="px-4 pt-3">
        <QuickAdd defaultCategory={filter === 'personal' ? 'personal' : 'academic'} />
      </div>

      <div className="mt-2 flex items-center gap-1.5 overflow-x-auto px-4 pb-1">
        <FilterChip active={filter === 'all'} onClick={() => setFilter('all')} label="All" />
        <FilterChip
          active={filter === 'personal'}
          onClick={() => setFilter('personal')}
          label="Personal"
        />
        {courses.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setFilter(filter === c.id ? 'all' : c.id)}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
              filter === c.id
                ? 'border-transparent text-white'
                : 'border-line text-ink-2 hover:text-ink'
            }`}
            style={filter === c.id ? { backgroundColor: c.color } : undefined}
          >
            <Dot color={filter === c.id ? '#fff' : c.color} size={6} />
            {c.code || c.name}
          </button>
        ))}
      </div>

      <div className="grid flex-1 grid-cols-1 gap-3 overflow-y-auto px-4 pb-4 pt-1 md:grid-cols-2">
        {overdue.length > 0 && (
          <section>
            <div className="mb-1">
              <SectionHeader title="Overdue" count={overdue.length} />
            </div>
            <TaskList
              tasks={overdue}
              onToggle={toggleTask}
              onEdit={onEdit}
              onDelete={onDelete}
              emptyTitle="No overdue tasks"
            />
          </section>
        )}

        <section>
          <div className="mb-1">
            <SectionHeader title="Today" count={today.length} />
          </div>
          <TaskList
            tasks={today}
            onToggle={toggleTask}
            onEdit={onEdit}
            onDelete={onDelete}
            emptyTitle="Nothing due today"
          />
        </section>

        <section>
          <div className="mb-1">
            <SectionHeader title="Upcoming" count={upcoming.length} />
          </div>
          <TaskList
            tasks={upcoming}
            onToggle={toggleTask}
            onEdit={onEdit}
            onDelete={onDelete}
            emptyTitle="No upcoming deadlines"
          />
        </section>
      </div>
    </div>
  )
}

function FilterChip({
  active,
  onClick,
  label
}: {
  active: boolean
  onClick: () => void
  label: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
        active ? 'border-transparent bg-white/[0.14] text-ink' : 'border-line text-ink-2 hover:text-ink'
      }`}
    >
      {label}
    </button>
  )
}
