import { SPACE_COPY } from '@shared/spaces'
import { useState } from 'react'
import type { Course } from '@shared/types'
import { useStore } from '../store'
import { COURSE_COLORS } from '../lib/tasks'
import { Modal } from './Modal'
import { Button } from './ui'
import { TrashIcon } from './Icon'

interface CourseEditorProps {
  course?: Course
  onClose: () => void
}

export function CourseEditor({ course, onClose }: CourseEditorProps) {
  const { addCourse, updateCourse, deleteCourse } = useStore()
  const [name, setName] = useState(course?.name ?? '')
  const [code, setCode] = useState(course?.code ?? '')
  const [instructor, setInstructor] = useState(course?.instructor ?? '')
  const [brightspaceUrl, setBrightspaceUrl] = useState(course?.brightspaceUrl ?? '')
  const [color, setColor] = useState(course?.color ?? SPACE_COPY.defaultColor)
  const [error, setError] = useState<string | null>(null)

  const save = async (): Promise<void> => {
    if (!name.trim()) {
      setError(SPACE_COPY.nameRequired)
      return
    }
    try {
      if (course) {
        await updateCourse(course.id, { name, code, instructor, color, brightspaceUrl })
      } else {
        await addCourse({ name, code, instructor, color, brightspaceUrl })
      }
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save space')
    }
  }

  const remove = async (): Promise<void> => {
    if (!course) return
    await deleteCourse(course.id)
    onClose()
  }

  return (
    <Modal title={course ? 'Edit space' : 'New space'} onClose={onClose} width={400}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1.5">
            <span className="text-[11px] font-medium text-ink-3">Code (optional)</span>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="CS 101"
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-[13px] text-ink outline-none focus:border-line-strong"
            />
          </label>
          <label className="space-y-1.5">
            <span className="text-[11px] font-medium text-ink-3">Instructor (academic, optional)</span>
            <input
              value={instructor}
              onChange={(e) => setInstructor(e.target.value)}
              placeholder="Optional"
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-[13px] text-ink outline-none focus:border-line-strong"
            />
          </label>
        </div>

        <label className="block space-y-1.5">
          <span className="text-[11px] font-medium text-ink-3">Space name</span>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void save()
            }}
            placeholder={SPACE_COPY.examples}
            className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-[14px] text-ink outline-none focus:border-line-strong"
          />
        </label>

        <label className="block space-y-1.5">
          <span className="text-[11px] font-medium text-ink-3">Brightspace page (optional)</span>
          <input
            type="url"
            value={brightspaceUrl}
            onChange={(e) => setBrightspaceUrl(e.target.value)}
            placeholder="https://brightspace.binghamton.edu/d2l/home/…"
            spellCheck={false}
            className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-[13px] text-ink outline-none focus:border-line-strong"
          />
        </label>

        <div className="space-y-1.5">
          <span className="text-[11px] font-medium text-ink-3">Color</span>
          <div className="flex flex-wrap gap-2">
            {COURSE_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                className={`flex h-7 w-7 items-center justify-center rounded-full transition-transform ${
                  color === c ? 'scale-110 ring-2 ring-white/60 ring-offset-2 ring-offset-surface-2' : ''
                }`}
                style={{ backgroundColor: c }}
                aria-label={`Color ${c}`}
              />
            ))}
          </div>
        </div>

        {error && <p className="text-xs text-[#f87171]">{error}</p>}

        <div className="flex items-center justify-between pt-1">
          {course ? (
            <Button variant="danger" size="sm" onClick={() => void remove()}>
              <TrashIcon width={13} height={13} />
              Delete
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="subtle" size="md" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" size="md" onClick={() => void save()}>
              {course ? 'Save' : 'Add space'}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
