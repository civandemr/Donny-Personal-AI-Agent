import { useState } from 'react'
import type { ApprovalProposal, Category, Priority, TaskPatchFields } from '@shared/types'
import { useStore } from '../store'
import { PRIORITY_LABELS } from '../lib/tasks'
import { approvalChangeRows, buildEditDraft, type CourseLabeler } from '../lib/approvalDiff'
import { Button } from './ui'
import { CheckIcon, PencilIcon, SparkleIcon, XIcon } from './Icon'
import { PRIORITY_COLORS } from './TaskRow'

interface ApprovalCardProps {
  proposal: ApprovalProposal
  onChanged: (proposal: ApprovalProposal) => void
}

const ACTION_LABEL: Record<ApprovalProposal['actionType'], string> = {
  create_task: 'Create task',
  update_task: 'Update task',
  complete_task: 'Complete task'
}

const STATUS_STYLE: Record<ApprovalProposal['status'], string> = {
  pending: 'text-[#fbbf24] bg-[#fbbf24]/[0.12]',
  approved: 'text-[#34d399] bg-[#34d399]/[0.12]',
  rejected: 'text-ink-3 bg-white/[0.06]',
  failed: 'text-[#f87171] bg-[#f87171]/[0.12]',
  expired: 'text-ink-3 bg-white/[0.06]'
}

function actionLabel(action: ApprovalProposal['actionType']): string {
  return ACTION_LABEL[action] ?? 'Action'
}

function statusStyle(status: ApprovalProposal['status']): string {
  return STATUS_STYLE[status] ?? 'text-ink-3 bg-white/[0.06]'
}

export function ApprovalCard({ proposal, onChanged }: ApprovalCardProps) {
  const { courses, refresh } = useStore()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<TaskPatchFields>(proposal.fields)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const before = proposal.before
  const pending = proposal.status === 'pending'
  const isCreate = proposal.actionType === 'create_task'
  const isComplete = proposal.actionType === 'complete_task'

  const title = isCreate ? proposal.fields.title : before?.title
  const done = isComplete && (proposal.fields.completed ?? false)

  const labelCourse: CourseLabeler = (courseId) => {
    if (courseId == null) return null
    const course = courses.find((c) => c.id === courseId)
    if (!course) return null
    return course.code ? `${course.code} — ${course.name}` : course.name
  }
  const rows = approvalChangeRows(proposal, labelCourse)

  const approve = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const result = await window.donny.ai.approveProposal(
        proposal.id,
        editing ? draft : undefined
      )
      onChanged(result.proposal)
      if (!result.ok) setError(result.error ?? 'The action could not be completed')
      else void refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Approval failed')
    } finally {
      setBusy(false)
      setEditing(false)
    }
  }

  const reject = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const updated = await window.donny.ai.rejectProposal(proposal.id)
      onChanged(updated)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rejection failed')
    } finally {
      setBusy(false)
    }
  }

  const saveEdits = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const updated = await window.donny.ai.editProposal(proposal.id, draft)
      onChanged(updated)
      setDraft(updated.fields)
      setEditing(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save changes')
    } finally {
      setBusy(false)
    }
  }

  const startEdit = (): void => {
    setDraft(buildEditDraft(proposal))
    setError(null)
    setEditing(true)
  }

  return (
    <div className="w-full max-w-[95%] rounded-2xl border border-line bg-surface p-3.5">
      <div className="flex items-center gap-2">
        <SparkleIcon width={14} height={14} className="shrink-0 text-accent" />
        <span className="text-[12px] font-semibold text-ink">
          {isComplete && !done ? 'Reopen task' : actionLabel(proposal.actionType)}
        </span>
        <span className={`ml-auto rounded-full px-2 py-0.5 text-[10px] font-medium ${statusStyle(proposal.status)}`}>
          {proposal.status}
        </span>
      </div>

      {!isCreate && title && <p className="mt-2 text-[14px] font-medium text-ink">{title}</p>}

      {pending && editing ? (
        <EditForm isComplete={isComplete} draft={draft} courses={courses} onChange={setDraft} />
      ) : (
        <div className="mt-2 space-y-1.5">
          {rows.length > 0 ? (
            rows.map((row) =>
              row.from === '' ? (
                <Row key={row.key} label={row.label} value={row.to} />
              ) : (
                <ArrowRow
                  key={row.key}
                  label={row.label}
                  from={row.from}
                  to={row.to}
                  tone={
                    row.key === 'priority' && proposal.fields.priority
                      ? PRIORITY_COLORS[proposal.fields.priority]
                      : undefined
                  }
                />
              )
            )
          ) : (
            <Row label="Change" value={proposal.summary} />
          )}
          <p className="pt-0.5 text-[10px] text-ink-3">{proposal.summary}</p>
        </div>
      )}

      {error && <p className="mt-2 text-[11px] text-[#f87171]">{error}</p>}

      {pending ? (
        <div className="mt-3 flex items-center gap-2">
          <Button variant="primary" size="sm" onClick={() => void approve()} disabled={busy}>
            <CheckIcon width={13} height={13} />
            Approve
          </Button>
          {editing ? (
            <>
              <Button variant="subtle" size="sm" onClick={() => void saveEdits()} disabled={busy}>
                Save
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setEditing(false)} disabled={busy}>
                Cancel
              </Button>
            </>
          ) : (
            <Button variant="subtle" size="sm" onClick={startEdit} disabled={busy}>
              <PencilIcon width={12} height={12} />
              Edit
            </Button>
          )}
          <Button variant="danger" size="sm" onClick={() => void reject()} disabled={busy}>
            <XIcon width={12} height={12} />
            Reject
          </Button>
        </div>
      ) : (
        <p className="mt-3 text-[10px] text-ink-3">
          {proposal.status === 'approved'
            ? 'Approved and applied.'
            : proposal.status === 'rejected'
              ? 'Rejected — no changes were made.'
              : proposal.status === 'expired'
                ? 'Expired — no changes were made.'
                : 'This action could not be completed.'}
        </p>
      )}
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline gap-2 text-[12px]">
      <span className="w-28 shrink-0 text-ink-3">{label}</span>
      <span className="min-w-0 flex-1 whitespace-pre-wrap break-words text-ink">{value}</span>
    </div>
  )
}

function ArrowRow({ label, from, to, tone }: { label: string; from: string; to: string; tone?: string }) {
  return (
    <div className="flex items-baseline gap-2 text-[12px]">
      <span className="w-28 shrink-0 text-ink-3">{label}</span>
      <span className="min-w-0 flex-1 whitespace-pre-wrap break-words text-ink-3 line-through">{from}</span>
      <span className="shrink-0 text-ink-3">→</span>
      <span className="min-w-0 flex-1 whitespace-pre-wrap break-words font-medium text-ink" style={tone ? { color: tone } : undefined}>
        {to}
      </span>
    </div>
  )
}

interface EditFormProps {
  isComplete: boolean
  draft: TaskPatchFields
  courses: { id: number; code: string; name: string }[]
  onChange: (next: TaskPatchFields) => void
}

function EditForm({ isComplete, draft, courses, onChange }: EditFormProps) {
  if (isComplete) {
    return (
      <label className="mt-3 flex items-center gap-2 text-[12px] text-ink">
        <input
          type="checkbox"
          checked={draft.completed ?? false}
          onChange={(e) => onChange({ ...draft, completed: e.target.checked })}
        />
        Mark as completed
      </label>
    )
  }

  const update = (patch: Partial<TaskPatchFields>): void => onChange({ ...draft, ...patch })

  return (
    <div className="mt-3 space-y-2.5">
      <label className="block space-y-1">
        <span className="text-[10px] font-medium uppercase tracking-wide text-ink-3">Title</span>
        <input
          value={draft.title ?? ''}
          onChange={(e) => update({ title: e.target.value })}
          className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[13px] text-ink outline-none focus:border-line-strong"
        />
      </label>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="text-[10px] font-medium uppercase tracking-wide text-ink-3">Date</span>
          <input
            type="date"
            value={draft.dueDate ?? ''}
            onChange={(e) => update({ dueDate: e.target.value || null, dueTime: e.target.value ? draft.dueTime ?? null : null })}
            className="h-[32px] w-full rounded-lg border border-line bg-surface px-2 text-[12px] text-ink outline-none focus:border-line-strong"
          />
        </label>
        <label className="space-y-1">
          <span className="text-[10px] font-medium uppercase tracking-wide text-ink-3">Time</span>
          <input
            type="time"
            value={draft.dueTime ?? ''}
            disabled={!draft.dueDate}
            onChange={(e) => update({ dueTime: e.target.value || null })}
            className="h-[32px] w-full rounded-lg border border-line bg-surface px-2 text-[12px] text-ink outline-none focus:border-line-strong disabled:opacity-40"
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className="text-[10px] font-medium uppercase tracking-wide text-ink-3">Priority</span>
          <select
            value={draft.priority ?? 'medium'}
            onChange={(e) => update({ priority: e.target.value as Priority })}
            className="h-[32px] w-full rounded-lg border border-line bg-surface px-2 text-[12px] text-ink outline-none focus:border-line-strong"
          >
            {(Object.keys(PRIORITY_LABELS) as Priority[]).map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABELS[p]}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-[10px] font-medium uppercase tracking-wide text-ink-3">Category</span>
          <select
            value={draft.category ?? 'personal'}
            onChange={(e) => update({ category: e.target.value as Category })}
            className="h-[32px] w-full rounded-lg border border-line bg-surface px-2 text-[12px] text-ink outline-none focus:border-line-strong"
          >
            <option value="personal">Personal</option>
            <option value="academic">Academic</option>
          </select>
        </label>
      </div>

      {draft.category === 'academic' && (
        <label className="block space-y-1">
          <span className="text-[10px] font-medium uppercase tracking-wide text-ink-3">Course</span>
          <select
            value={draft.courseId ?? ''}
            onChange={(e) => update({ courseId: e.target.value ? Number(e.target.value) : null })}
            className="h-[32px] w-full rounded-lg border border-line bg-surface px-2 text-[12px] text-ink outline-none focus:border-line-strong"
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

      <label className="block space-y-1">
        <span className="text-[10px] font-medium uppercase tracking-wide text-ink-3">Notes</span>
        <textarea
          value={draft.notes ?? ''}
          onChange={(e) => update({ notes: e.target.value })}
          rows={2}
          className="w-full resize-none rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[12px] text-ink outline-none focus:border-line-strong"
        />
      </label>
    </div>
  )
}
