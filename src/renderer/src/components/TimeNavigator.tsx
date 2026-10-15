import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeftIcon, ChevronRightIcon } from './Icon'

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec'
]

interface TimeNavigatorProps {
  current: Date
  anchor: { top: number; left: number }
  onJump: (d: Date) => void
  onClose: () => void
}

export function TimeNavigator({ current, anchor, onJump, onClose }: TimeNavigatorProps) {
  const [year, setYear] = useState(current.getFullYear())
  const rootRef = useRef<HTMLDivElement>(null)
  const yearsRef = useRef<HTMLDivElement>(null)

  const baseYear = current.getFullYear()
  const years = useMemo(() => {
    const out: number[] = []
    for (let y = baseYear - 80; y <= baseYear + 80; y++) out.push(y)
    return out
  }, [baseYear])

  const left = Math.max(8, Math.min(anchor.left, window.innerWidth - 300))

  useEffect(() => {
    rootRef.current?.focus()
  }, [])

  useEffect(() => {
    const el = yearsRef.current?.querySelector<HTMLElement>(`[data-year="${year}"]`)
    el?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [year])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    function onDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
    }
  }, [onClose])

  const scrollYears = (dir: number) => {
    yearsRef.current?.scrollBy({ left: dir * 200, behavior: 'smooth' })
  }

  const jumpTo = (y: number, month: number) => onJump(new Date(y, month, 1))

  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-label="Time navigator"
      tabIndex={-1}
      className="donny-cal-nav"
      style={{ top: anchor.top, left }}
    >
      <div className="donny-cal-nav-head">
        <button
          type="button"
          className="donny-cal-nav-arrow"
          aria-label="Scroll earlier years"
          onClick={() => scrollYears(-1)}
        >
          <ChevronLeftIcon width={14} height={14} />
        </button>
        <div ref={yearsRef} className="donny-cal-nav-years">
          {years.map((y) => (
            <button
              key={y}
              type="button"
              data-year={y}
              aria-pressed={y === year}
              className={`donny-cal-nav-year ${y === year ? 'is-active' : ''} ${
                y === baseYear ? 'is-current' : ''
              }`}
              onClick={() => setYear(y)}
            >
              {y}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="donny-cal-nav-arrow"
          aria-label="Scroll later years"
          onClick={() => scrollYears(1)}
        >
          <ChevronRightIcon width={14} height={14} />
        </button>
      </div>

      <div className="donny-cal-nav-months">
        {MONTHS_SHORT.map((label, i) => {
          const active = i === current.getMonth() && year === current.getFullYear()
          return (
            <button
              key={label}
              type="button"
              aria-pressed={active}
              className={`donny-cal-nav-month ${active ? 'is-active' : ''}`}
              onClick={() => jumpTo(year, i)}
            >
              {label}
            </button>
          )
        })}
      </div>
    </div>,
    document.body
  )
}
