import { useState, type ReactElement } from 'react'
import type { Course, Task } from '@shared/types'
import { useStore } from '../store'
import { TasksView } from './TasksView'
import { CalendarView } from './CalendarView'
import { CoursesView } from './CoursesView'
import { StatsView } from './StatsView'
import { SettingsView } from './SettingsView'
import { InboxIcon, CalendarIcon, BookIcon, ChartIcon, GearIcon, ChatIcon } from '../components/Icon'
import { QuickAccessSection } from '../components/QuickAccess'

type View = 'chat' | 'tasks' | 'calendar' | 'courses' | 'stats' | 'settings'

interface FullViewProps {
  selectedDate: string
  onSelectDate: (iso: string) => void
  onEditTask: (task: Task) => void
  onDeleteTask: (task: Task) => void
  onNewTask: (dueDate?: string | null) => void
  onEditCourse: (course: Course) => void
  onDeleteCourse: (course: Course) => void
  onNewCourse: () => void
  onOpenChat: () => void
}

const NAV: { id: View; label: string; icon: (p: { width: number; height: number }) => ReactElement }[] = [
  { id: 'chat', label: 'Chat', icon: (p) => <ChatIcon {...p} /> },
  { id: 'tasks', label: 'Tasks', icon: (p) => <InboxIcon {...p} /> },
  { id: 'calendar', label: 'Calendar', icon: (p) => <CalendarIcon {...p} /> },
  { id: 'courses', label: 'Spaces', icon: (p) => <BookIcon {...p} /> },
  { id: 'stats', label: 'AI Usage', icon: (p) => <ChartIcon {...p} /> },
  { id: 'settings', label: 'Settings', icon: (p) => <GearIcon {...p} /> }
]

export function FullView({
  selectedDate,
  onSelectDate,
  onEditTask,
  onDeleteTask,
  onNewTask,
  onEditCourse,
  onDeleteCourse,
  onNewCourse,
  onOpenChat
}: FullViewProps) {
  const [view, setView] = useState<View>('tasks')
  const { tasks } = useStore()
  const openCount = tasks.filter((t) => !t.completed).length

  return (
    <div className="flex h-full overflow-hidden">
      <aside className="flex w-44 shrink-0 flex-col border-r border-line p-2">
        <nav className="flex flex-col gap-0.5">
          {NAV.map((item) => {
            const active = view === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => (item.id === 'chat' ? onOpenChat() : setView(item.id))}
                className={`flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-colors ${
                  active ? 'bg-white/[0.08] text-ink' : 'text-ink-3 hover:bg-white/[0.04] hover:text-ink-2'
                }`}
              >
                <span className={active ? 'text-accent' : ''}>
                  {item.icon({ width: 15, height: 15 })}
                </span>
                {item.label}
              </button>
            )
          })}
        </nav>

        <QuickAccessSection />

        <div className="mt-auto rounded-xl bg-surface p-3">
          <p className="tabular text-[18px] font-semibold text-ink">{openCount}</p>
          <p className="text-[10px] text-ink-3">open tasks</p>
        </div>
      </aside>

      <main className="min-w-0 flex-1">
        {view === 'tasks' && (
          <TasksView onEdit={onEditTask} onDelete={onDeleteTask} onNew={() => onNewTask()} />
        )}
        {view === 'calendar' && (
          <CalendarView
            selectedDate={selectedDate}
            onSelectDate={onSelectDate}
            onEdit={onEditTask}
            onDelete={onDeleteTask}
            onNewTask={onNewTask}
          />
        )}
        {view === 'courses' && (
          <CoursesView onEdit={onEditCourse} onDelete={onDeleteCourse} onNew={onNewCourse} />
        )}
        {view === 'stats' && <StatsView />}
        {view === 'settings' && <SettingsView />}
      </main>
    </div>
  )
}
