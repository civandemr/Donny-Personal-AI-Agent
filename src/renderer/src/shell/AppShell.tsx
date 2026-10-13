import type { DonnyCoreState } from '../lib/coreState'
import { useCallback, useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import type { Course, Task } from '@shared/types'
import { useStore } from '../store'
import { WindowChrome } from './WindowChrome'
import { useWindowShell } from './useWindowShell'
import { ModeRouter } from './ModeRouter'
import { TaskEditor } from '../components/TaskEditor'
import { CourseEditor } from '../components/CourseEditor'
import { ChatView } from '../components/ChatView'
import { todayISO } from '../lib/date'
import { accentForeground, lighten, rgba } from '../lib/color'

interface EditorState {
  task?: Task
  dueDate?: string | null
}

export function AppShell() {
  const { loading, error, refresh, prefs, deleteTask, deleteCourse } = useStore()
  const { state, resolution, actions } = useWindowShell()
  const { collapsed, chatOpen, chatMounted } = state
  const { collapse, expand, openChat, closeChat } = actions
  const [coreState, setCoreState] = useState<DonnyCoreState>('idle')
  const presence = resolution.layout === 'mini' && !collapsed && !chatOpen
  const [taskEditor, setTaskEditor] = useState<EditorState | null>(null)
  const [courseEditor, setCourseEditor] = useState<{ course?: Course } | null>(null)
  const [selectedDate, setSelectedDate] = useState<string>(todayISO())

  useEffect(() => {
    if (collapsed) {
      setTaskEditor(null)
      setCourseEditor(null)
    }
  }, [collapsed])

  useEffect(() => {
    actions.setMiniEditor(!collapsed && !!(taskEditor || courseEditor))
  }, [actions, collapsed, state.layout, taskEditor, courseEditor])

  const openNewTask = useCallback((dueDate?: string | null) => {
    setTaskEditor({ dueDate: dueDate ?? null })
  }, [])

  const openEditTask = useCallback((task: Task) => {
    setTaskEditor({ task })
  }, [])

  const handleDeleteTask = useCallback(
    (task: Task) => {
      void deleteTask(task.id)
    },
    [deleteTask]
  )

  const accentStyle = {
    '--color-accent': prefs.accent,
    '--color-on-accent': accentForeground(prefs.accent),
    '--color-accent-strong': lighten(prefs.accent, 0.12),
    '--color-accent-soft': rgba(prefs.accent, 0.15)
  } as CSSProperties

  return (
    <div className={collapsed ? 'app-shell mini-window mini-rest-window h-full w-full overflow-hidden' : `app-shell flex h-full flex-col overflow-hidden${presence ? ' mini-window' : ''}`} style={accentStyle}>
      <WindowChrome
        collapsed={collapsed}
        presence={presence}
        coreState={coreState}
        onTogglePresentation={() => actions.setPresentation(presence ? 'workspace' : 'mini')}
        onCollapse={collapse}
        onExpand={expand}
        onOpenChat={openChat}
        onAddTask={() => { expand(); openNewTask() }}
      />

      {chatMounted && (
        <div className={chatOpen && !collapsed ? 'min-h-0 flex-1' : 'hidden'}>
          <ChatView onClose={closeChat} onCoreStateChange={setCoreState} />
        </div>
      )}

      {!collapsed && !chatOpen &&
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
            className="rounded-lg bg-accent px-3 py-1.5 text-[12px] font-medium text-white"
          >
            Retry
          </button>
        </div>
      ) : (
        <div className="min-h-0 flex-1">
          <ModeRouter
            layout={resolution.layout}
            coreState={coreState}
            actionsOpen={state.miniPanelOpen}
            onToggleActions={() => actions.setMiniPanel(!state.miniPanelOpen)}
            onOpenWorkspace={() => actions.setPresentation('workspace')}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            onEditTask={openEditTask}
            onDeleteTask={handleDeleteTask}
            onNewTask={openNewTask}
            onEditCourse={(course) => setCourseEditor({ course })}
            onDeleteCourse={(course) => void deleteCourse(course.id)}
            onNewCourse={() => setCourseEditor({})}
            onOpenChat={openChat}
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
      {!collapsed && courseEditor && (
        <CourseEditor course={courseEditor.course} onClose={() => setCourseEditor(null)} />
      )}
    </div>
  )
}
