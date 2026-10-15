import { useMemo, useRef, useState } from 'react'
import type { Course, Task } from '@shared/types'
import {
  addMonths,
  formatMonthYear,
  parseISODate,
  startOfWeek,
  toISODate,
  todayISO
} from '../lib/date'
import { ChevronLeftIcon, ChevronRightIcon } from './Icon'
import { TimeNavigator } from './TimeNavigator'

interface CalendarProps {
  tasks: Task[]
  courses: Course[]
  selectedDate: string
  onSelectDate: (iso: string) => void
}

const WEEKDAY_HEADERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

export function Calendar({ tasks, courses, selectedDate, onSelectDate }: CalendarProps) {
  const [month, setMonth] = useState<Date>(() => {
    const d = parseISODate(todayISO())
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })

  const [navOpen, setNavOpen] = useState(false)
  const [navAnchor, setNavAnchor] = useState({ top: 0, left: 0 })
  const headingRef = useRef<HTMLButtonElement>(null)

  const openNav = () => {
    const rect = headingRef.current?.getBoundingClientRect()
    if (rect) setNavAnchor({ top: rect.bottom + 6, left: rect.left })
    setNavOpen(true)
  }

  const jumpToMonth = (d: Date) => {
    setMonth(new Date(d.getFullYear(), d.getMonth(), 1))
    setNavOpen(false)
  }

  const courseById = useMemo(() => {
    const map = new Map<number, Course>()
    for (const c of courses) map.set(c.id, c)
    return map
  }, [courses])

  const tasksByDate = useMemo(() => {
    const map = new Map<string, Task[]>()
    for (const t of tasks) {
      if (!t.dueDate) continue
      const list = map.get(t.dueDate) ?? []
      list.push(t)
      map.set(t.dueDate, list)
    }
    return map
  }, [tasks])

  const days = useMemo(() => {
    const start = startOfWeek(month)
    const cells: { date: Date; inMonth: boolean }[] = []
    for (let i = 0; i < 42; i++) {
      const d = new Date(start)
      d.setDate(start.getDate() + i)
      cells.push({ date: d, inMonth: d.getMonth() === month.getMonth() })
    }
    return cells
  }, [month])

  const today = todayISO()

  return (
    <div className="donny-cal space-y-2">
      <div className="flex items-center justify-between">
        <button
          ref={headingRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={navOpen}
          onClick={() => (navOpen ? setNavOpen(false) : openNav())}
          className="donny-cal-heading text-[13px] font-semibold text-ink"
        >
          {formatMonthYear(month)}
        </button>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setMonth((m) => addMonths(m, -1))}
            className="donny-cal-navbtn flex h-7 w-7 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-white/[0.06] hover:text-ink"
          >
            <ChevronLeftIcon width={15} height={15} />
          </button>
          <button
            type="button"
            onClick={() => {
              const d = parseISODate(today)
              setMonth(new Date(d.getFullYear(), d.getMonth(), 1))
              onSelectDate(today)
            }}
            className="donny-cal-navbtn rounded-lg px-2 py-1 text-[11px] font-medium text-ink-3 transition-colors hover:bg-white/[0.06] hover:text-ink"
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => setMonth((m) => addMonths(m, 1))}
            className="donny-cal-navbtn flex h-7 w-7 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-white/[0.06] hover:text-ink"
          >
            <ChevronRightIcon width={15} height={15} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1">
        {WEEKDAY_HEADERS.map((d, i) => (
          <div key={i} className="donny-cal-weekday pb-1 text-center text-[10px] font-medium text-ink-3">
            {d}
          </div>
        ))}

        {days.map(({ date, inMonth }) => {
          const iso = toISODate(date)
          const isToday = iso === today
          const isSelected = iso === selectedDate
          const dayTasks = (tasksByDate.get(iso) ?? []).filter((t) => !t.completed)

          return (
            <button
              key={iso}
              type="button"
              onClick={() => onSelectDate(iso)}
              aria-pressed={isSelected}
              aria-current={isToday ? 'date' : undefined}
              className={`donny-cal-day flex h-11 flex-col items-center justify-start rounded-lg pt-1 ${
                isSelected ? 'is-selected' : isToday ? 'is-today' : ''
              } ${!inMonth ? 'is-outside' : ''}`}
            >
              <span className="donny-cal-daynum tabular text-[11px] font-medium leading-none">{date.getDate()}</span>
              {dayTasks.length > 0 && (
                <span className="mt-1 flex items-center gap-0.5">
                  {dayTasks.slice(0, 3).map((t) => (
                    <span
                      key={t.id}
                      className="donny-cal-dot rounded-full"
                      style={{
                        backgroundColor: isSelected
                          ? '#fff'
                          : (t.courseId ? courseById.get(t.courseId)?.color : undefined) ?? 'var(--color-accent)'
                      }}
                    />
                  ))}
                  {dayTasks.length > 3 && (
                    <span className={`donny-cal-more text-[7px] leading-none ${isSelected ? 'text-white' : 'text-ink-3'}`}>
                      +{dayTasks.length - 3}
                    </span>
                  )}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {navOpen && (
        <TimeNavigator
          current={month}
          anchor={navAnchor}
          onJump={jumpToMonth}
          onClose={() => setNavOpen(false)}
        />
      )}
    </div>
  )
}
