import { SPACE_COPY } from '@shared/spaces'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { Category, Priority } from '@shared/types'
import { useStore } from '../store'
import { PRIORITY_LABELS } from '../lib/tasks'
import { PlusIcon } from './Icon'
import { todayISO } from '../lib/date'

interface QuickAddProps {
  compact?: boolean
  defaultCategory?: Category
  defaultCourseId?: number | null
  defaultDueDate?: string | null
  placeholder?: string
  autoFocus?: boolean
}

export function QuickAdd({
  compact = false,
  defaultCategory = 'personal',
  defaultCourseId = null,
  defaultDueDate = null,
  placeholder = 'Add a task…',
  autoFocus = false
}: QuickAddProps) {
  const { courses, addTask } = useStore()
  const [title, setTitle] = useState('')
  const [focused, setFocused] = useState(false)
  const [category, setCategory] = useState<Category>(defaultCategory)
  const [priority, setPriority] = useState<Priority>('medium')
  const [courseId, setCourseId] = useState<number | null>(defaultCourseId)
  const [dueDate, setDueDate] = useState<string | null>(defaultDueDate)
  const [dueTime, setDueTime] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus()
  }, [autoFocus])

  const submit = async (): Promise<void> => {
    const value = title.trim()
    if (!value) return
    await addTask({
      title: value,
      priority,
      category,
      courseId: courseId,
      dueDate: dueDate || null,
      dueTime: dueDate ? dueTime : null
    })
    setTitle('')
    setPriority('medium')
    setCourseId(defaultCourseId)
    setDueDate(defaultDueDate)
    setDueTime(null)
    inputRef.current?.focus()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') {
      e.preventDefault()
      void submit()
    } else if (e.key === 'Escape') {
      inputRef.current?.blur()
    }
  }

  return (
    <div className="app-no-drag">
      <div
        className={`flex items-center gap-2 rounded-xl border transition-colors ${
          focused ? 'border-line-strong bg-surface-2' : 'border-line bg-surface'
        }`}
      >
        <button
          type="button"
          onClick={() => void submit()}
          disabled={!title.trim()}
          className="ml-2 flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-ink-3 transition-colors hover:bg-white/[0.08] hover:text-accent disabled:opacity-30"
          title="Add task"
          aria-label="Add task"
        >
          <PlusIcon width={15} height={15} />
        </button>
        <input
          ref={inputRef}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          aria-label={placeholder}
          className="h-8 w-full bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-3"
        />
      </div>

      {!compact && focused && (
        <div className="cf-fade mt-2 flex flex-wrap items-center gap-1.5">
          <div className="flex overflow-hidden rounded-lg border border-line">
            {(['personal', 'academic'] as Category[]).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                className={`px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  category === c ? 'bg-white/[0.1] text-ink' : 'text-ink-3 hover:text-ink-2'
                }`}
              >
                {c === 'academic' ? 'Academic' : 'Personal'}
              </button>
            ))}
          </div>

          {(
            <select
              value={courseId ?? ''}
              onChange={(e) => setCourseId(e.target.value ? Number(e.target.value) : null)}
              className="h-[26px] rounded-lg border border-line bg-surface px-2 text-[11px] text-ink-2 outline-none"
            >
              <option value="">{SPACE_COPY.unassigned}</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code || c.name}
                </option>
              ))}
            </select>
          )}

          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as Priority)}
            className="h-[26px] rounded-lg border border-line bg-surface px-2 text-[11px] text-ink-2 outline-none"
          >
            {(Object.keys(PRIORITY_LABELS) as Priority[]).map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABELS[p]}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={dueDate ?? ''}
            min={todayISO()}
            onChange={(e) => {
              setDueDate(e.target.value || null)
              if (!e.target.value) setDueTime(null)
            }}
            className="h-[26px] rounded-lg border border-line bg-surface px-2 text-[11px] text-ink-2 outline-none"
          />

          {dueDate && (
            <input
              type="time"
              value={dueTime ?? ''}
              onChange={(e) => setDueTime(e.target.value || null)}
              className="h-[26px] rounded-lg border border-line bg-surface px-2 text-[11px] text-ink-2 outline-none"
            />
          )}
        </div>
      )}
    </div>
  )
}
