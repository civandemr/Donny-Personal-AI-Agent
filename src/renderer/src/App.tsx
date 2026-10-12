import { useCallback, useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import type { Course, Task } from '@shared/types'
import { StoreProvider, useStore } from './store'
import { TitleBar } from './components/TitleBar'
import { CollapsedBar } from './components/CollapsedBar'
import { TaskEditor } from './components/TaskEditor'
import { CourseEditor } from './components/CourseEditor'
import { MiniView } from './views/MiniView'
import { MediumView } from './views/MediumView'
import { FullView } from './views/FullView'
import { ChatView } from './components/ChatView'
import { todayISO } from './lib/date'
import { lighten, rgba } from './lib/color'

type Mode = 'mini' | 'medium' | 'full'

function useWindowWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth)
  useEffect(() => {
    const onResize = (): void => setWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return width
}

function modeForWidth(width: number): Mode {
  if (width < 520) return 'mini'
  if (width < 980) return 'medium'
  return 'full'
}

interface EditorState {
  task?: Task
  dueDate?: string | null
}

function AppInner() {
  const { loading, error, refresh, prefs, deleteTask, deleteCourse } = useStore()
  const width = useWindowWidth()
  const mode = modeForWidth(width)

  const [collapsed, setCollapsed] = useState(false)
  const [chatOpen, setChatOpen] = useState(false)
  const [chatMounted, setChatMounted] = useState(false)
  const [taskEditor, setTaskEditor] = useState<EditorState | null>(null)
  const [courseEditor, setCourseEditor] = useState<{ course?: Course } | null>(null)
  const [selectedDate, setSelectedDate] = useState<string>(todayISO())

  useEffect(() => {
    const unsubscribe = window.donny.window.onCollapsedChange((value) => {
      setCollapsed(value)
      if (value) {
        setTaskEditor(null)
        setCourseEditor(null)
      }
    })
    return unsubscribe
  }, [])

  const collapse = useCallback(() => {
    setCollapsed(true)
    setChatOpen(false)
    setTaskEditor(null)
    setCourseEditor(null)
    window.donny.window.collapse()
  }, [])

  const openChat = useCallback(() => {
    setChatMounted(true)
    setChatOpen(true)
    window.donny.window.setChatLayout(true)
  }, [])

  const closeChat = useCallback(() => {
    setChatOpen(false)
    window.donny.window.setChatLayout(false)
  }, [])

  const expand = useCallback(() => {
    window.donny.window.expand()
  }, [])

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
    '--color-accent-strong': lighten(prefs.accent, 0.12),
    '--color-accent-soft': rgba(prefs.accent, 0.15)
  } as CSSProperties

  if (collapsed) {
    return (
      <div className="h-full w-full overflow-hidden" style={accentStyle}>
        <CollapsedBar onExpand={expand} onAddTask={() => openNewTask()} />
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col overflow-hidden" style={accentStyle}>
      <TitleBar onCollapse={collapse} onOpenChat={openChat} />

      {chatMounted && (
        <div className={chatOpen ? 'min-h-0 flex-1' : 'hidden'}>
          <ChatView onClose={closeChat} />
        </div>
      )}

      {!chatOpen &&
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
          {mode === 'mini' && <MiniView onEdit={openEditTask} onDelete={handleDeleteTask} />}
          {mode === 'medium' && (
            <MediumView
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              onEdit={openEditTask}
              onDelete={handleDeleteTask}
            />
          )}
          {mode === 'full' && (
            <FullView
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
          )}
        </div>
      ))}

      {taskEditor && (
        <TaskEditor
          task={taskEditor.task}
          initialDueDate={taskEditor.dueDate}
          onClose={() => setTaskEditor(null)}
        />
      )}
      {courseEditor && (
        <CourseEditor course={courseEditor.course} onClose={() => setCourseEditor(null)} />
      )}
    </div>
  )
}

export default function App() {
  return (
    <StoreProvider>
      <AppInner />
    </StoreProvider>
  )
}
