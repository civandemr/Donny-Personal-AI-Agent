import { SPACE_COPY } from '@shared/spaces'
import { useEffect, useState } from 'react'
import type { Category, Priority, ReminderState, Task } from '@shared/types'
import { useStore } from '../store'
import { PRIORITY_LABELS } from '../lib/tasks'
import { resolveBrightspaceTarget, BRIGHTSPACE_LABELS } from '../lib/brightspace'
import { Modal } from './Modal'
import { Button } from './ui'
import { PRIORITY_COLORS } from './TaskRow'
import {
  reminderChoiceFrom,
  reminderExplanation,
  reminderIsDue,
  reminderRuleFrom,
  type ReminderChoice
} from '../lib/reminders'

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
  const [reminderMode, setReminderMode] = useState<ReminderChoice>(
    task ? 'off' : prefs.remindersEnabledByDefault ? 'custom' : 'off'
  )
  const [customReminderTime, setCustomReminderTime] = useState(prefs.defaultReminderTime)
  const [reminderState, setReminderState] = useState<ReminderState | null>(null)
  const [reminderLoaded, setReminderLoaded] = useState(!task)
  const [reminderLoadFailed, setReminderLoadFailed] = useState(false)
  const [reminderDirty, setReminderDirty] = useState(false)
  const [snoozing, setSnoozing] = useState(false)
  const [snoozeMessage, setSnoozeMessage] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const course = task?.courseId != null ? courses.find((c) => c.id === task.courseId) : undefined
  const brightspaceTarget = resolveBrightspaceTarget(
    task?.externalUrl,
    course,
    prefs.brightspaceHomeUrl
  )

  useEffect(() => {
    if (task || reminderDirty) return
    if (!prefs.remindersEnabledByDefault) {
      setReminderMode('off')
      return
    }
    setReminderMode(dueTime ? 'at_due' : 'custom')
    setCustomReminderTime(prefs.defaultReminderTime)
  }, [task, reminderDirty, prefs.remindersEnabledByDefault, prefs.defaultReminderTime, dueTime])

  useEffect(() => {
    if (!task) {
      setReminderLoaded(true)
      return
    }
    let cancelled = false
    setReminderLoaded(false)
    setReminderLoadFailed(false)
    void window.donny.reminders
      .get(task.id)
      .then((state) => {
        if (cancelled) return
        setReminderState(state)
        setReminderMode(reminderChoiceFrom(state.reminder))
        if (state.reminder?.customTime) setCustomReminderTime(state.reminder.customTime)
        setReminderDirty(false)
        setReminderLoaded(true)
      })
      .catch(() => {
        if (cancelled) return
        setReminderLoadFailed(true)
        setReminderLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [task])

  const reminderControlsDisabled = !!task && (!reminderLoaded || reminderLoadFailed)
  const reminderHint = reminderExplanation(
    reminderMode,
    dueDate,
    dueTime,
    customReminderTime
  )
  const canSnooze = !!task && !task.completed && reminderIsDue(reminderState?.reminder)

  const snooze = async (): Promise<void> => {
    if (!task || snoozing) return
    setSnoozing(true)
    setSnoozeMessage(null)
    try {
      const state = await window.donny.reminders.snooze(task.id)
      setReminderState(state)
      setSnoozeMessage('Reminder snoozed for 15 minutes.')
    } catch (err) {
      setSnoozeMessage(err instanceof Error ? err.message : 'Could not snooze reminder')
    } finally {
      setSnoozing(false)
    }
  }

  const save = async (): Promise<void> => {
    if (!title.trim()) {
      setError('Title is required')
      return
    }
    if (reminderMode === 'custom' && !customReminderTime) {
      setError('Choose a reminder time')
      return
    }
    setSaving(true)
    setError(null)
    let createdTask: Task | null = null
    try {
      let targetId: number
      if (task) {
        await updateTask(task.id, {
          title,
          notes,
          priority,
          category,
          courseId: courseId,
          dueDate: dueDate || null,
          dueTime: dueDate ? dueTime : null
        })
        targetId = task.id
      } else {
        createdTask = await addTask({
          title,
          notes,
          priority,
          category,
          courseId: courseId,
          dueDate: dueDate || null,
          dueTime: dueDate ? dueTime : null
        })
        targetId = createdTask.id
      }

      const shouldPersistReminder =
        reminderLoaded && !reminderLoadFailed && reminderDirty
      if (shouldPersistReminder) {
        const rule = reminderRuleFrom(reminderMode, customReminderTime)
        if (!rule) await window.donny.reminders.remove(targetId)
        else await window.donny.reminders.set(targetId, rule)
      }
      onClose()
    } catch (err) {
      if (createdTask) {
        try {
          await deleteTask(createdTask.id)
        } catch {
          /* keep the task if cleanup fails */
        }
      }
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
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-ink-3">Reminder</span>
            {canSnooze && (
              <button
                type="button"
                onClick={() => void snooze()}
                disabled={snoozing}
                className="rounded-md px-2 py-1 text-[10px] font-medium text-ink-3 transition-colors hover:bg-white/[0.06] hover:text-ink disabled:opacity-40"
              >
                {snoozing ? 'Snoozing…' : 'Snooze 15 min'}
              </button>
            )}
          </div>
          <select
            aria-label="Reminder"
            value={reminderMode}
            disabled={reminderControlsDisabled}
            onChange={(e) => {
              setReminderMode(e.target.value as ReminderChoice)
              setReminderDirty(true)
              setSnoozeMessage(null)
            }}
            className="h-[34px] w-full rounded-lg border border-line bg-surface px-2.5 text-[12px] text-ink outline-none disabled:opacity-40"
          >
            <option value="off">Off</option>
            <option value="at_due">At task time</option>
            <option value="5">5 minutes before</option>
            <option value="15">15 minutes before</option>
            <option value="30">30 minutes before</option>
            <option value="60">60 minutes before</option>
            <option value="custom">Custom reminder time</option>
          </select>

          {reminderMode === 'custom' && (
            <input
              type="time"
              aria-label="Custom reminder time"
              value={customReminderTime}
              disabled={reminderControlsDisabled}
              onChange={(e) => {
                setCustomReminderTime(e.target.value)
                setReminderDirty(true)
              }}
              className="h-[34px] w-full rounded-lg border border-line bg-surface px-2.5 text-[12px] text-ink outline-none disabled:opacity-40"
            />
          )}

          {reminderHint && (
            <p className="text-[10px] leading-4 text-[#fbbf24]">{reminderHint}</p>
          )}
          {reminderLoadFailed && (
            <p className="text-[10px] leading-4 text-ink-3">
              Could not load reminder settings. The existing reminder will be left unchanged.
            </p>
          )}
          {snoozeMessage && (
            <p className="text-[10px] leading-4 text-ink-3">{snoozeMessage}</p>
          )}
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

        {(
          <label className="block space-y-1.5">
            <span className="text-[11px] font-medium text-ink-3">Space</span>
            <select
              value={courseId ?? ''}
              onChange={(e) => setCourseId(e.target.value ? Number(e.target.value) : null)}
              className="h-[34px] w-full rounded-lg border border-line bg-surface px-2.5 text-[13px] text-ink outline-none focus:border-line-strong"
            >
              <option value="">{SPACE_COPY.unassigned}</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code ? `${c.code} — ${c.name}` : c.name}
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
