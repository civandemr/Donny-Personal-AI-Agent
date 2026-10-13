import { useState } from 'react'
import type { Category, Priority, Task } from '@shared/types'
import { useStore } from '../store'
import { PRIORITY_LABELS } from '../lib/tasks'
import { resolveBrightspaceTarget, BRIGHTSPACE_LABELS } from '../lib/brightspace'
import { Modal } from './Modal'
import { Button } from './ui'
import { PRIORITY_COLORS } from './TaskRow'

interface TaskEditorProps {
  task?: Task
  initialDueDate?: string | null
  onClose: () => void
}

export function TaskEditor({ task, initialDueDate, onClose }: TaskEditorProps) {
  const { courses, prefs, addTask, updateTask, deleteTask } = useStore()
  const [title, setTitle] = useState(task?.title ?? '')
  const [notes, setNotes] = useState(task?.notes ?? '')
  const [priority, setPriority] = useState<Priority>(task?.priority ?? 'medium')
  const [category, setCategory] = useState<Category>(task?.category ?? 'personal')
  const [courseId, setCourseId] = useState<number | null>(task?.courseId ?? null)
  const [dueDate, setDueDate] = useState<string | null>(
    task?.dueDate ?? initialDueDate ?? null
  )
  const [dueTime, setDueTime] = useState<string | null>(task?.dueTime ?? null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const course = task?.courseId != null ? courses.find((c) => c.id === task.courseId) : undefined
  const brightspaceTarget = resolveBrightspaceTarget(
    task?.externalUrl,
    course,
    prefs.brightspaceHomeUrl
  )

  const save = async (): Promise<void> => {
    if (!title.trim()) {
      setError('Title is required')
      return
    }
    setSaving(true)
    setError(null)
    try {
      if (task) {
        await updateTask(task.id, {
          title,
          notes,
          priority,
          category,
          courseId: category === 'academic' ? courseId : null,
          dueDate: dueDate || null,
          dueTime: dueDate ? dueTime : null
        })
      } else {
        await addTask({
          title,
          notes,
          priority,
          category,
          courseId: category === 'academic' ? courseId : null,
          dueDate: dueDate || null,
          dueTime: dueDate ? dueTime : null
        })
      }
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save task')
      setSaving(false)
    }
  }

  const remove = async (): Promise<void> => {
    if (!task) return
    await deleteTask(task.id)
    onClose()
  }

  return (
    <Modal title={task ? 'Edit task' : 'New task'} onClose={onClose}>
      <div className="task-editor space-y-3">
        {task?.externalSource && (
          <div className="rounded-lg bg-white/[0.04] px-3 py-2 text-[11px] text-ink-3">
            Imported from {task.externalSource === 'brightspace' ? 'Brightspace' : 'an ICS file'}
          </div>
        )}

        {task?.externalSource != null && (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface px-3 py-2">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-ink-2">Open in Brightspace</p>
              <p className="truncate text-[10px] text-ink-3">
                {BRIGHTSPACE_LABELS[brightspaceTarget.level]}
              </p>
            </div>
            <Button
              variant="subtle"
              size="sm"
              onClick={() => void window.donny.app.openExternal(brightspaceTarget.url)}
            >
              Open ↗
            </Button>
          </div>
        )}

        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void save()
          }}
          placeholder="Task title"
          className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-[14px] text-ink outline-none focus:border-line-strong"
        />

        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Notes (optional)"
          rows={2}
          className="w-full resize-none rounded-lg border border-line bg-surface px-3 py-2 text-[13px] text-ink outline-none focus:border-line-strong"
        />

        <div className="space-y-1.5">
          <span className="text-[11px] font-medium text-ink-3">Priority</span>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(PRIORITY_LABELS) as Priority[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPriority(p)}
                className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                  priority === p
                    ? 'border-line-strong bg-white/[0.08] text-ink'
                    : 'border-line text-ink-3 hover:text-ink-2'
                }`}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: PRIORITY_COLORS[p] }}
                />
                {PRIORITY_LABELS[p]}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1.5">
            <span className="text-[11px] font-medium text-ink-3">Due date</span>
            <input
              type="date"
              value={dueDate ?? ''}
              onChange={(e) => {
                setDueDate(e.target.value || null)
                if (!e.target.value) setDueTime(null)
              }}
              className="h-[34px] w-full rounded-lg border border-line bg-surface px-2.5 text-[13px] text-ink outline-none"
            />
          </label>

          <div className="space-y-1.5">
            <span className="text-[11px] font-medium text-ink-3">Due time</span>
            <div className="flex items-center gap-1.5">
              <input
                type="time"
                value={dueTime ?? ''}
                disabled={!dueDate}
                onChange={(e) => setDueTime(e.target.value || null)}
                className="h-[34px] flex-1 rounded-lg border border-line bg-surface px-2.5 text-[13px] text-ink outline-none disabled:opacity-40"
              />
              {dueTime && (
                <button
                  type="button"
                  onClick={() => setDueTime(null)}
                  className="shrink-0 rounded-lg px-2 py-1 text-[11px] font-medium text-ink-3 transition-colors hover:bg-white/[0.06] hover:text-ink"
                >
                  Clear time
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="text-[11px] font-medium text-ink-3">Category</span>
          <div className="flex gap-1.5">
            {(['academic', 'personal'] as Category[]).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                className={`rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors ${
                  category === c
                    ? 'border-line-strong bg-white/[0.08] text-ink'
                    : 'border-line text-ink-3 hover:text-ink-2'
                }`}
              >
                {c === 'academic' ? 'Academic' : 'Personal'}
              </button>
            ))}
          </div>
        </div>

        {category === 'academic' && (
          <label className="block space-y-1.5">
            <span className="text-[11px] font-medium text-ink-3">Course</span>
            <select
              value={courseId ?? ''}
              onChange={(e) => setCourseId(e.target.value ? Number(e.target.value) : null)}
              className="h-[34px] w-full rounded-lg border border-line bg-surface px-2.5 text-[13px] text-ink outline-none focus:border-line-strong"
            >
              <option value="">No course</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.name}
                </option>
              ))}
            </select>
          </label>
        )}

        {error && <p className="text-xs text-[#f87171]">{error}</p>}

        <div className="flex items-center justify-between pt-1">
          {task ? (
            <Button variant="danger" size="sm" onClick={() => void remove()}>
              Delete
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="subtle" size="md" onClick={onClose}>
              Cancel
            </Button>
            <Button size="md" className="task-editor-action" onClick={() => void save()} disabled={saving}>
              {task ? 'Save' : 'Add task'}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
