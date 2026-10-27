import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import type {
  Course,
  CourseInput,
  CoursePatch,
  Preferences,
  Task,
  TaskInput,
  TaskPatch
} from '@shared/types'

export interface StoreValue {
  tasks: Task[]
  courses: Course[]
  prefs: Preferences
  loading: boolean
  error: string | null
  refresh: () => Promise<void>
  addTask: (input: TaskInput) => Promise<Task>
  updateTask: (id: number, patch: TaskPatch) => Promise<void>
  deleteTask: (id: number) => Promise<void>
  toggleTask: (id: number, completed: boolean) => Promise<void>
  addCourse: (input: CourseInput) => Promise<Course>
  updateCourse: (id: number, patch: CoursePatch) => Promise<void>
  deleteCourse: (id: number) => Promise<void>
  setPrefs: (patch: Partial<Preferences>) => Promise<void>
  setAlwaysOnTop: (value: boolean) => Promise<void>
}

const StoreContext = createContext<StoreValue | null>(null)

export function StoreProvider({ children }: { children: ReactNode }): ReactNode {
  const [tasks, setTasks] = useState<Task[]>([])
  const [courses, setCourses] = useState<Course[]>([])
  const [prefs, setPrefsState] = useState<Preferences>({
    alwaysOnTop: false,
    launchAtLogin: false,
    accent: '#9a79f2',
    brightspaceHomeUrl: 'https://brightspace.binghamton.edu/',
    remindersEnabledByDefault: true,
    defaultReminderTime: '09:00'
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const refresh = useCallback(async () => {
    try {
      const [taskList, courseList, prefsState] = await Promise.all([
        window.donny.tasks.list(),
        window.donny.courses.list(),
        window.donny.prefs.get()
      ])
      if (!mounted.current) return
      setTasks(taskList)
      setCourses(courseList)
      setPrefsState(prefsState.prefs)
      setError(null)
    } catch (err) {
      if (!mounted.current) return
      setError(err instanceof Error ? err.message : 'Failed to load data')
    } finally {
      if (mounted.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    const unsubscribe = window.donny.integrations.onSynced(() => {
      void refresh()
    })
    return unsubscribe
  }, [refresh])

  const addTask = useCallback(async (input: TaskInput) => {
    const created = await window.donny.tasks.create(input)
    setTasks((prev) => [created, ...prev])
    return created
  }, [])

  const updateTask = useCallback(async (id: number, patch: TaskPatch) => {
    const updated = await window.donny.tasks.update(id, patch)
    setTasks((prev) => prev.map((t) => (t.id === id ? updated : t)))
  }, [])

  const deleteTask = useCallback(async (id: number) => {
    await window.donny.tasks.remove(id)
    setTasks((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const toggleTask = useCallback(async (id: number, completed: boolean) => {
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, completed } : t)))
    try {
      const updated = await window.donny.tasks.toggle(id, completed)
      setTasks((prev) => prev.map((t) => (t.id === id ? updated : t)))
    } catch {
      setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, completed: !completed } : t)))
    }
  }, [])

  const addCourse = useCallback(async (input: CourseInput) => {
    const created = await window.donny.courses.create(input)
    setCourses((prev) => [...prev, created])
    return created
  }, [])

  const updateCourse = useCallback(async (id: number, patch: CoursePatch) => {
    const updated = await window.donny.courses.update(id, patch)
    setCourses((prev) => prev.map((c) => (c.id === id ? updated : c)))
  }, [])

  const deleteCourse = useCallback(async (id: number) => {
    await window.donny.courses.remove(id)
    setCourses((prev) => prev.filter((c) => c.id !== id))
    setTasks((prev) => prev.map((t) => (t.courseId === id ? { ...t, courseId: null } : t)))
  }, [])

  const setPrefs = useCallback(async (patch: Partial<Preferences>) => {
    const result = await window.donny.prefs.set(patch)
    setPrefsState(result.prefs)
  }, [])

  const setAlwaysOnTop = useCallback(async (value: boolean) => {
    await window.donny.window.setAlwaysOnTop(value)
    setPrefsState((prev) => ({ ...prev, alwaysOnTop: value }))
  }, [])

  const value = useMemo<StoreValue>(
    () => ({
      tasks,
      courses,
      prefs,
      loading,
      error,
      refresh,
      addTask,
      updateTask,
      deleteTask,
      toggleTask,
      addCourse,
      updateCourse,
      deleteCourse,
      setPrefs,
      setAlwaysOnTop
    }),
    [
      tasks,
      courses,
      prefs,
      loading,
      error,
      refresh,
      addTask,
      updateTask,
      deleteTask,
      toggleTask,
      addCourse,
      updateCourse,
      deleteCourse,
      setPrefs,
      setAlwaysOnTop
    ]
  )

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore must be used within StoreProvider')
  return ctx
}
