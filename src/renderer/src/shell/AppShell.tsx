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
  const [taskEditor, setTaskEditor] = useState<EditorState | null>(null)
  const [courseEditor, setCourseEditor] = useState<{ course?: Course } | null>(null)
  const [selectedDate, setSelectedDate] = useState<string>(todayISO())

  useEffect(() => {
    if (collapsed) {
      setTaskEditor(null)
      setCourseEditor(null)
    }
  }, [collapsed])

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
    <div className={collapsed ? 'h-full w-full overflow-hidden' : 'flex h-full flex-col overflow-hidden'} style={accentStyle}>
      <WindowChrome
        collapsed={collapsed}
        onCollapse={collapse}
        onExpand={expand}
        onOpenChat={openChat}
        onAddTask={() => openNewTask()}
      />

      {chatMounted && (
        <div className={chatOpen && !collapsed ? 'min-h-0 flex-1' : 'hidden'}>
          <ChatView onClose={closeChat} />
        </div>
      )}

      {!collapsed && !chatOpen &&
        (loading ? (
        <div className="flex flex-1 items-center justify-center">
          <span className="text-[12px] text-ink-3">Loading…</span>
        </div>
      ) : error ? (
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
