import { useId } from 'react'
import type { Course, Task } from '@shared/types'
import { APP_DISPLAY_NAME } from '../lib/runtime'
import { useStore } from '../store'
import { formatTime12h, relativeDueLabel } from '../lib/date'
import { overdueTasks, dueTodayTasks, upcomingTasks, urgentTasks, compareDue, todayProgress } from '../lib/tasks'
import { CORE_LABELS, type DonnyCoreState } from '../lib/coreState'
import { DonnyCore } from '../components/DonnyCore'
import { Button, Checkbox } from '../components/ui'
import { ChatIcon, ChevronDownIcon, PlusIcon, TrashIcon } from '../components/Icon'

interface MiniViewProps {
  onEdit: (task: Task) => void
  onDelete: (task: Task) => void
  onNewTask: () => void
  onOpenWorkspace: () => void
  onOpenChat: () => void
  coreState: DonnyCoreState
  actionsOpen: boolean
  onToggleActions: () => void
}

export function miniTaskSummary(tasks: Task[]) {
  const overdue = overdueTasks(tasks)
  const today = dueTodayTasks(tasks)
  const upcoming = upcomingTasks(tasks)
  const upNext = [...today, ...upcoming].sort(compareDue).slice(0, overdue.length ? 2 : 3)
  return { overdue, today, upcoming, upNext, urgent: urgentTasks(tasks), progress: todayProgress(tasks) }
}

export interface MiniPresenceProps extends MiniViewProps {
  tasks: Task[]
  courses: Course[]
  loading?: boolean
  error?: string | null
  onRetry: () => void
  onToggle: (id: number, completed: boolean) => void
  actionsId: string
}

/** Approved presence surface. Chat and all task operations retain their existing owners. */
export function MiniPresence({ tasks, courses, loading, error, onRetry, onToggle, onEdit, onDelete, onNewTask, onOpenWorkspace, onOpenChat, coreState, actionsId, actionsOpen, onToggleActions }: MiniPresenceProps) {
  const { overdue, today, upNext } = miniTaskSummary(tasks)
  const approval = coreState === 'awaiting-approval'
  const taskItem = (task: Task) => {
    const course = courses.find((c) => c.id === task.courseId)
    return (
      <li key={task.id} className="mini-task">
        <Checkbox checked={task.completed} onChange={(checked) => onToggle(task.id, checked)} size={16} aria-label={`Complete ${task.title}`} />
        <button className="mini-task-content" type="button" onClick={() => onEdit(task)} aria-label={`Edit ${task.title}`}>
          <span className="mini-task-title">{task.title}</span>
          <span className="mini-task-meta">
            {course && <span>{course.code || course.name} · </span>}
            {task.dueDate && <span>{relativeDueLabel(task.dueDate)}</span>}
            {task.externalSource && <span> · {task.externalSource === 'brightspace' ? 'D2L' : 'ICS'}</span>}
          </span>
        </button>
        {task.dueTime && <span className="mini-task-time">{formatTime12h(task.dueTime)}</span>}
        <button type="button" className="mini-task-delete" aria-label={`Delete ${task.title}`} title="Delete task" onClick={() => onDelete(task)}>
          <TrashIcon width={13} height={13} />
        </button>
      </li>
    )
  }
  return (
    <section className="mini-presence" aria-label="Mini — Presence">
      <div className="mini-presence-bar app-drag">
        <button type="button" className="mini-core-entry app-no-drag" onClick={onOpenChat} aria-label={approval ? 'Review approval in conversation' : 'Open conversation with Donny'}>
          <DonnyCore size={44} state={coreState} />
        </button>
        <div className="mini-presence-identity">
          <h1 aria-label={APP_DISPLAY_NAME}>Donny</h1>
          <p role="status">{CORE_LABELS[coreState]}{coreState === 'idle' ? '.' : ''}</p>
        </div>
        <button type="button" className="mini-chat-entry app-no-drag" onClick={onOpenChat} aria-label={approval ? 'Review approval in conversation' : 'Chat with Donny'}>
          <ChatIcon width={14} height={14} />
          <span>{approval ? 'Review' : 'Chat'}</span>
        </button>
        <button type="button" className="mini-actions-toggle app-no-drag" onClick={onToggleActions} aria-expanded={actionsOpen} aria-controls={actionsId} aria-label={actionsOpen ? 'Hide tasks and quick actions' : 'Show tasks and quick actions'} title="Tasks and quick actions"
          onKeyDown={(event) => { if (event.key === 'Escape' && actionsOpen) onToggleActions() }}>
          <ChevronDownIcon width={16} height={16} />
        </button>
      </div>

      <div id={actionsId} hidden={!actionsOpen} className="mini-secondary" aria-label="Tasks and quick actions" onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          onToggleActions()
          event.currentTarget.parentElement?.querySelector<HTMLButtonElement>('.mini-actions-toggle')?.focus()
        }
      }}>
        <div className="mini-quick-actions">
          <button type="button" className="mini-add-task" onClick={onNewTask}><PlusIcon width={14} height={14} />Add task</button>
        </div>
        <div className="mini-context-heading">
          <h2>{overdue.length > 0 ? 'Needs attention' : 'Up next'}</h2>
          <span>{new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</span>
        </div>
        {loading ? (
          <div className="mini-message" role="status"><p>Loading your day</p><span>Your tasks will appear here.</span></div>
        ) : error ? (
          <div className="mini-message" role="alert"><p>Couldn’t load your tasks</p><span>Please try again.</span><Button variant="subtle" onClick={onRetry}>Retry</Button></div>
        ) : (
          <div className="mini-tasks-scroll" tabIndex={0} aria-label="Upcoming and overdue tasks">
            {overdue.length > 0 && <ul>{overdue.slice(0, 2).map(taskItem)}</ul>}
            {upNext.length > 0 && <>{overdue.length > 0 && <h3 className="mini-list-heading">Up next</h3>}<ul>{upNext.map(taskItem)}</ul></>}
            {overdue.length === 0 && upNext.length === 0 && <div className="mini-message"><p>A little room to breathe.</p><span>Nothing due. Add a task when you’re ready.</span></div>}
          </div>
        )}
        <footer className="mini-footer">
          <span>{!loading && !error && `${today.length} due today${overdue.length ? ` · ${overdue.length} overdue` : ''}`}</span>
          <button type="button" onClick={onOpenWorkspace}>Open Workspace <span aria-hidden="true">↗</span></button>
        </footer>
      </div>
    </section>
  )
}

export function MiniView(props: MiniViewProps) {
  const { tasks, courses, loading, error, refresh, toggleTask } = useStore()
  const actionsId = useId()
  return <MiniPresence {...props} actionsId={actionsId} tasks={tasks} courses={courses} loading={loading} error={error} onRetry={() => void refresh()} onToggle={toggleTask} />
}
