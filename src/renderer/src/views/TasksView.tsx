import { useMemo, useState } from 'react'
import type { Task } from '@shared/types'
import { useStore } from '../store'
import {
  overdueTasks,
  dueTodayTasks,
  upcomingTasks,
  pastImportedTasks,
  dashboardTasks,
  sortByDue,
  compareDue
} from '../lib/tasks'
import { TaskList } from '../components/TaskList'
import { SearchIcon, PlusIcon } from '../components/Icon'
import { EmptyState, Button } from '../components/ui'

type Tab = 'all' | 'today' | 'upcoming' | 'overdue' | 'past' | 'completed'
type Sort = 'due' | 'priority' | 'created'

const PRIORITY_ORDER: Record<Task['priority'], number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3
}

const EMPTY: Record<Tab, { title: string; hint?: string }> = {
  all: { title: 'No tasks yet', hint: 'Create a task to get started' },
  today: { title: 'Nothing due today' },
  upcoming: { title: 'No upcoming deadlines' },
  overdue: { title: 'No overdue tasks' },
  past: { title: 'No past assignments', hint: 'Past Brightspace events appear here' },
  completed: { title: 'No completed tasks' }
}

interface TasksViewProps {
  onEdit: (task: Task) => void
  onDelete: (task: Task) => void
  onNew: () => void
}

export function TasksView({ onEdit, onDelete, onNew }: TasksViewProps) {
  const { tasks, courses, toggleTask } = useStore()
  const [tab, setTab] = useState<Tab>('today')
  const [sort, setSort] = useState<Sort>('due')
  const [query, setQuery] = useState('')
  const [courseId, setCourseId] = useState<number | null>(null)

  const dashboard = useMemo(() => dashboardTasks(tasks), [tasks])

  const filtered = useMemo(() => {
    let list: Task[]
    switch (tab) {
      case 'today':
        list = dueTodayTasks(tasks)
        break
      case 'upcoming':
        list = upcomingTasks(tasks)
        break
      case 'overdue':
        list = overdueTasks(tasks)
        break
      case 'past':
        list = pastImportedTasks(tasks)
        break
      case 'completed':
        list = dashboard.filter((t) => t.completed)
        break
      default:
        list = dashboard
    }

    if (courseId != null) list = list.filter(t => t.courseId === courseId)
    if (query.trim()) {
      const q = query.trim().toLowerCase()
      list = list.filter((t) => t.title.toLowerCase().includes(q))
    }

    switch (sort) {
      case 'priority':
        list = [...list].sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority])
        break
      case 'created':
        list = [...list].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
        break
      default:
        list = tab === 'past' ? [...list].sort((a, b) => compareDue(b, a)) : sortByDue(list)
    }
    return list
  }, [tasks, dashboard, tab, sort, query, courseId])

  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: 'today', label: 'Today', count: dueTodayTasks(tasks).length },
    { id: 'upcoming', label: 'Upcoming', count: upcomingTasks(tasks).length },
    { id: 'overdue', label: 'Overdue', count: overdueTasks(tasks).length },
    { id: 'all', label: 'All', count: dashboard.filter((t) => !t.completed).length },
    { id: 'past', label: 'Past', count: pastImportedTasks(tasks).length },
    { id: 'completed', label: 'Completed', count: dashboard.filter((t) => t.completed).length }
  ]

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex items-center gap-3 px-5 pb-3 pt-4">
        <div className="flex h-8 flex-1 items-center gap-2 rounded-lg border border-line bg-surface px-2.5">
          <SearchIcon width={14} height={14} className="text-ink-3" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tasks…"
            className="w-full bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-3"
          />
        </div>
        <select aria-label="Filter by Space" value={courseId ?? ''}
          onChange={e => setCourseId(e.target.value ? Number(e.target.value) : null)}
          className="h-8 rounded-lg border border-line bg-surface px-2 text-[12px] text-ink-2 outline-none">
          <option value="">All Spaces</option>
          {courses.map(c => <option key={c.id} value={c.id}>{c.code || c.name}</option>)}
        </select>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as Sort)}
          className="h-8 rounded-lg border border-line bg-surface px-2 text-[12px] text-ink-2 outline-none"
        >
          <option value="due">Sort: Due date</option>
          <option value="priority">Sort: Priority</option>
          <option value="created">Sort: Created</option>
        </select>
        <Button variant="subtle" size="sm" onClick={onNew} title="New task (manual)">
          <PlusIcon width={13} height={13} />
          New
        </Button>
      </div>

      <div className="flex gap-1 overflow-x-auto px-5 pb-3">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`shrink-0 rounded-lg px-2.5 py-1 text-[12px] font-medium transition-colors ${
              tab === t.id ? 'bg-white/[0.1] text-ink' : 'text-ink-3 hover:text-ink-2'
            }`}
          >
            {t.label}
            <span className="tabular ml-1.5 text-[10px] text-ink-3">{t.count}</span>
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto px-3 pb-4">
        {filtered.length === 0 ? (
          <EmptyState
            title={EMPTY[tab].title}
            hint={query ? 'Try a different search' : EMPTY[tab].hint}
          />
        ) : (
          <TaskList
            tasks={filtered}
            onToggle={toggleTask}
            onEdit={onEdit}
            onDelete={onDelete}
            emptyTitle="No tasks"
          />
        )}
      </div>
    </div>
  )
}
