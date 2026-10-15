import { useMemo, useState } from 'react'
import type { Course, Task } from '@shared/types'
import { useStore } from '../store'
import { useConversation } from '../conversation'
import type { WorkspacePage } from '../lib/navigation'
import { TasksView } from './TasksView'
import { CalendarView } from './CalendarView'
import { CoursesView } from './CoursesView'
import { StatsView } from './StatsView'
import { SettingsView } from './SettingsView'
import { AppNav } from '../components/AppNav'
import { ConversationPane } from '../components/ConversationPane'
import { Dot } from '../components/ui'
import { formatTime12h } from '../lib/date'
import { compareDue, dueTodayTasks, upcomingTasks, todayProgress, overdueTasks } from '../lib/tasks'
import { InfoIcon, PlusIcon, ChevronRightIcon, SquarePenIcon, XIcon } from '../components/Icon'

interface WorkspaceViewProps {
  /** Selected workspace page (owned above so it survives the full conversation). */
  page: WorkspacePage
  onPageChange: (page: WorkspacePage) => void
  /** Right-side assistant panel (owned above so the chrome toggle shares it). */
  assistantOpen: boolean
  onToggleAssistant: () => void
  selectedDate: string
  onSelectDate: (iso: string) => void
  onEditTask: (task: Task) => void
  onDeleteTask: (task: Task) => void
  onNewTask: (dueDate?: string | null) => void
  onEditCourse: (course: Course) => void
  onDeleteCourse: (course: Course) => void
  onNewCourse: () => void
  /** Open the existing full conversation (native chat presentation). */
  onOpenConversation: () => void
}

type PanelTab = 'donny' | 'agenda'

/** Workspace — productivity pages with one shared Donny assistant always available. */
export function WorkspaceView({
  page,
  onPageChange,
  assistantOpen,
  onToggleAssistant,
  selectedDate,
  onSelectDate,
  onEditTask,
  onDeleteTask,
  onNewTask,
  onEditCourse,
  onDeleteCourse,
  onNewCourse,
  onOpenConversation
}: WorkspaceViewProps) {
  const { tasks, courses } = useStore()
  const { activeConversation, coreState, proposals, newChat } = useConversation()
  const [tab, setTab] = useState<PanelTab>('donny')

  const openCount = tasks.filter((t) => !t.completed).length
  const progress = todayProgress(tasks)
  const pendingApprovals = proposals.filter((p) => p.status === 'pending').length

  const startNewChat = (): void => {
    newChat()
    onOpenConversation()
  }

  const agenda = useMemo(() => {
    const overdue = overdueTasks(tasks)
    const today = dueTodayTasks(tasks)
    const upcoming = upcomingTasks(tasks)
    return [...overdue, ...today, ...upcoming].sort(compareDue).slice(0, 8)
  }, [tasks])

  return (
    <div className={`donny-workspace ${assistantOpen ? 'is-panel-open' : 'is-panel-closed'}`}>
      <AppNav
        coreState={coreState}
        active={page}
        onSelect={(target) => (target === 'donny' ? onOpenConversation() : onPageChange(target))}
        pendingApprovals={pendingApprovals}
        progress={{ percent: progress.percent, openCount }}
        onNewChat={startNewChat}
      />

      <main className="donny-workspace-main">
        {page === 'tasks' && <TasksView onEdit={onEditTask} onDelete={onDeleteTask} onNew={() => onNewTask()} />}
        {page === 'calendar' && (
          <CalendarView
            selectedDate={selectedDate}
            onSelectDate={onSelectDate}
            onEdit={onEditTask}
            onDelete={onDeleteTask}
            onNewTask={onNewTask}
          />
        )}
        {page === 'courses' && (
          <CoursesView onEdit={onEditCourse} onDelete={onDeleteCourse} onNew={onNewCourse} />
        )}
        {page === 'stats' && <StatsView />}
        {page === 'settings' && <SettingsView />}
      </main>

      {assistantOpen && <div className="donny-panel-scrim" onClick={onToggleAssistant} />}

      <aside className="donny-assistant-panel" aria-label="Donny assistant">
        <div className="donny-assistant-head">
          <div className="donny-assistant-tabs" role="tablist" aria-label="Assistant views">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'donny'}
              className="donny-assistant-tab"
              onClick={() => setTab('donny')}
            >
              Donny
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'agenda'}
              className="donny-assistant-tab"
              onClick={() => setTab('agenda')}
            >
              Agenda
            </button>
          </div>
          <div className="flex-1" />
          <button
            type="button"
            className="donny-icon-button"
            onClick={startNewChat}
            title="New conversation"
            aria-label="New conversation"
          >
            <SquarePenIcon width={15} height={15} />
          </button>
          <button
            type="button"
            className="donny-icon-button"
            onClick={onOpenConversation}
            title="Open full conversation"
            aria-label="Open full conversation"
          >
            <ChevronRightIcon width={15} height={15} />
          </button>
          <button
            type="button"
            className="donny-icon-button"
            onClick={onToggleAssistant}
            title="Hide assistant"
            aria-label="Hide assistant"
          >
            <XIcon width={15} height={15} />
          </button>
        </div>

        {tab === 'donny' ? (
          <div className="donny-assistant-body">
            {pendingApprovals > 0 && (
              <button type="button" className="donny-assistant-notice" onClick={onOpenConversation}>
                <InfoIcon width={14} height={14} />
                <span>
                  {pendingApprovals === 1 ? '1 action needs approval' : `${pendingApprovals} actions need approval`}
                  {' — open the full conversation'}
                </span>
              </button>
            )}
            <ConversationPane compact hideProposals={pendingApprovals > 0} />
          </div>
        ) : (
          <div className="donny-assistant-body donny-assistant-agenda">
            <div className="flex items-center justify-between px-0.5 pb-1">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-text-muted">Agenda</h3>
              <button
                type="button"
                onClick={() => onNewTask()}
                className="flex items-center gap-1 text-[10px] font-medium text-accent hover:opacity-80"
              >
                <PlusIcon width={11} height={11} />
                Task
              </button>
            </div>
            <p className="pb-1 text-[10px] text-text-muted">
              {activeConversation ? `Conversation: ${activeConversation.title}` : 'No conversation yet'}
            </p>
            {agenda.length === 0 ? (
              <p className="py-2 text-[11px] text-text-muted">A little room to breathe.</p>
            ) : (
              <ul>
                {agenda.map((task) => {
                  const course = task.courseId != null ? courses.find((c) => c.id === task.courseId) : undefined
                  return (
                    <li key={task.id}>
                      <button type="button" className="donny-agenda-item" onClick={() => onEditTask(task)}>
                        <Dot color={course?.color ?? 'var(--color-ink-3)'} size={7} />
                        <span className="min-w-0 flex-1">
                          <span className={`block truncate text-[12px] ${task.completed ? 'text-text-muted line-through' : 'text-text-primary'}`}>
                            {task.title}
                          </span>
                          <span className="block truncate text-[10px] text-text-muted">
                            {course ? `${course.code || course.name} · ` : ''}
                            {task.dueTime ? formatTime12h(task.dueTime) : 'No time'}
                          </span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )}
      </aside>
    </div>
  )
}
