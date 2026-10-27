import { useCallback, useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import type { Course, Task } from '@shared/types'
import { useStore } from '../store'
import { useConversation } from '../conversation'
import { WindowChrome } from './WindowChrome'
import { useWindowShell } from './useWindowShell'
import { ModeRouter } from './ModeRouter'
import { resolveSurface } from './mode'
import type { WorkspacePage } from '../lib/navigation'
import { TaskEditor } from '../components/TaskEditor'
import { CourseEditor } from '../components/CourseEditor'
import { Modal } from '../components/Modal'
import { Button } from '../components/ui'
import { todayISO } from '../lib/date'
import { accentForeground, lighten, rgba } from '../lib/color'
import { clearSelectedTaskId } from '../lib/taskSelection'

interface EditorState {
  task?: Task
  dueDate?: string | null
}

export function AppShell() {
  const { loading, error, refresh, prefs, tasks, deleteTask, deleteCourse } = useStore()
  const { coreState, newChat } = useConversation()
  const { state, resolution, actions } = useWindowShell()
  const { collapsed } = state
  const { collapse, expand, openChat } = actions
  const surface = resolveSurface(state.layout, state.chatOpen, state.width)
  const presence = surface === 'mini' && !collapsed
  const [taskEditor, setTaskEditor] = useState<EditorState | null>(null)
  const [pendingDeleteTask, setPendingDeleteTask] = useState<Task | null>(null)
  const [courseEditor, setCourseEditor] = useState<{ course?: Course } | null>(null)
  const [selectedDate, setSelectedDate] = useState<string>(todayISO())
  const [workspacePage, setWorkspacePage] = useState<WorkspacePage>('tasks')
  const [assistantOpen, setAssistantOpen] = useState(
    () => typeof window !== 'undefined' && window.innerWidth >= 980
  )

  useEffect(() => {
    if (collapsed) {
      setTaskEditor(null)
      setPendingDeleteTask(null)
      setCourseEditor(null)
    }
  }, [collapsed])

  useEffect(() => {
    actions.setMiniEditor(!collapsed && !!(taskEditor || courseEditor))
  }, [actions, collapsed, surface, taskEditor, courseEditor])

  const openNewTask = useCallback((dueDate?: string | null) => {
    setTaskEditor({ dueDate: dueDate ?? null })
  }, [])

  const openEditTask = useCallback((task: Task) => {
    setTaskEditor({ task })
  }, [])

  useEffect(() => {
    return window.donny.reminders.onOpenTask((taskId) => {
      const open = (task: Task | undefined): void => {
        if (!task) return
        setWorkspacePage('tasks')
        openEditTask(task)
      }
      const current = tasks.find((task) => task.id === taskId)
      if (current) {
        open(current)
        return
      }
      void window.donny.tasks
        .list()
        .then((list) => open(list.find((task) => task.id === taskId)))
        .catch(() => {})
    })
  }, [openEditTask, tasks])

  const handleDeleteTask = useCallback((task: Task) => {
    setPendingDeleteTask(task)
  }, [])

  const confirmDeleteTask = useCallback(() => {
    if (!pendingDeleteTask) return
    const task = pendingDeleteTask
    setPendingDeleteTask(null)
    clearSelectedTaskId()
    void deleteTask(task.id)
  }, [deleteTask, pendingDeleteTask])

  // Navigate to a Workspace page from the unified rail, leaving the conversation.
  const navigateToPage = useCallback(
    (next: WorkspacePage) => {
      setWorkspacePage(next)
      if (surface !== 'workspace') actions.setPresentation('workspace')
    },
    [surface, actions]
  )

  // New Chat: start a lazy draft and surface the full conversation.
  const startNewChat = useCallback(() => {
    newChat()
    openChat()
  }, [newChat, openChat])

  // Cmd/Ctrl+N starts a new conversation while Donny is focused.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'n') {
        event.preventDefault()
        startNewChat()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [startNewChat])

  const accentStyle = {
    '--color-accent': prefs.accent,
    '--color-on-accent': accentForeground(prefs.accent),
    '--color-accent-strong': lighten(prefs.accent, 0.12),
    '--color-accent-soft': rgba(prefs.accent, 0.15)
  } as CSSProperties

  const scopeClass = collapsed
    ? 'mini-window mini-rest-window h-full w-full overflow-hidden'
    : surface === 'mini'
      ? 'mini-window'
      : surface === 'focus'
        ? 'focus-scope'
        : 'workspace-scope'

  return (
    <div className={`app-shell flex h-full flex-col overflow-hidden ${scopeClass}`} style={accentStyle}>
      <WindowChrome
        collapsed={collapsed}
        presence={presence}
        coreState={coreState}
        onTogglePresentation={() => actions.setPresentation(presence ? 'workspace' : 'mini')}
        onCollapse={collapse}
        onExpand={expand}
        onOpenChat={openChat}
        onAddTask={() => { expand(); openNewTask() }}
        assistantOpen={assistantOpen}
        onToggleAssistant={surface === 'workspace' ? () => setAssistantOpen((v) => !v) : undefined}
      />

      {!collapsed &&
        (loading && resolution.layout !== 'mini' ? (
        <div className="flex flex-1 items-center justify-center">
          <span className="text-[12px] text-ink-3">Loading…</span>
        </div>
      ) : error && resolution.layout !== 'mini' ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          <p className="text-[13px] text-ink-2">Something went wrong</p>
          <p className="text-[11px] text-ink-3">{error}</p>
          <button
            type="button"
            onClick={() => void refresh()}
            className="rounded-lg bg-accent px-3 py-1.5 text-[12px] font-medium text-on-accent"
          >
            Retry
          </button>
        </div>
      ) : (
        <div key={surface} className="donny-surface donny-surface-enter min-h-0 flex-1">
          <ModeRouter
            surface={surface}
            coreState={coreState}
            actionsOpen={state.miniPanelOpen}
            onToggleActions={() => actions.setMiniPanel(!state.miniPanelOpen)}
            onOpenFocus={openChat}
            onOpenWorkspace={() => actions.setPresentation('workspace')}
            onOpenPage={navigateToPage}
            workspace={{
              page: workspacePage,
              onPageChange: setWorkspacePage,
              assistantOpen,
              onToggleAssistant: () => setAssistantOpen((v) => !v),
              selectedDate,
              onSelectDate: setSelectedDate,
              onEditTask: openEditTask,
              onDeleteTask: handleDeleteTask,
              onNewTask: openNewTask,
              onEditCourse: (course) => setCourseEditor({ course }),
              onDeleteCourse: (course) => void deleteCourse(course.id),
              onNewCourse: () => setCourseEditor({})
            }}
          />
        </div>
      ))}

      {!collapsed && taskEditor && (
        <TaskEditor
          task={taskEditor.task}
          initialDueDate={taskEditor.dueDate}
          onClose={() => setTaskEditor(null)}
        />
      )}
      {!collapsed && pendingDeleteTask && (
        <Modal title="Delete task" onClose={() => setPendingDeleteTask(null)} width={360}>
          <div className="space-y-4">
            <p className="text-[13px] leading-relaxed text-ink-2">
              Delete <span className="font-medium text-ink">“{pendingDeleteTask.title}”</span>? This
              cannot be undone.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="subtle" size="md" autoFocus onClick={() => setPendingDeleteTask(null)}>
                Cancel
              </Button>
              <Button variant="danger" size="md" onClick={confirmDeleteTask}>
                Delete
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {!collapsed && courseEditor && (
        <CourseEditor course={courseEditor.course} onClose={() => setCourseEditor(null)} />
      )}
    </div>
  )
}
