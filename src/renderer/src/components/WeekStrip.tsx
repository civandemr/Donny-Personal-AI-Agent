import { useMemo } from 'react'
import type { Task } from '@shared/types'
import { formatWeekdayShort, startOfWeek, toISODate, todayISO } from '../lib/date'

interface WeekStripProps {
  tasks: Task[]
  selectedDate: string
  onSelectDate: (iso: string) => void
}

export function WeekStrip({ tasks, selectedDate, onSelectDate }: WeekStripProps) {
  const days = useMemo(() => {
    const start = startOfWeek(new Date())
    const list: { date: Date; iso: string }[] = []
    for (let i = 0; i < 7; i++) {
      const d = new Date(start)
      d.setDate(start.getDate() + i)
      list.push({ date: d, iso: toISODate(d) })
    }
    return list
  }, [])

  const counts = useMemo(() => {
    const map = new Map<string, number>()
    for (const t of tasks) {
      if (!t.dueDate || t.completed) continue
      map.set(t.dueDate, (map.get(t.dueDate) ?? 0) + 1)
    }
    return map
  }, [tasks])

  const today = todayISO()

  return (
    <div className="grid grid-cols-7 gap-1">
      {days.map(({ date, iso }) => {
        const isToday = iso === today
        const isSelected = iso === selectedDate
        const count = counts.get(iso) ?? 0
        return (
          <button
            key={iso}
            type="button"
            onClick={() => onSelectDate(iso)}
            className={`flex flex-col items-center gap-1 rounded-xl border py-2 transition-colors ${
              isSelected
                ? 'border-accent bg-accent-soft'
                : isToday
                  ? 'border-line-strong bg-white/[0.04]'
                  : 'border-line hover:bg-white/[0.04]'
            }`}
          >
            <span className={`text-[9px] font-semibold uppercase tracking-wide ${isToday ? 'text-accent' : 'text-ink-3'}`}>
              {formatWeekdayShort(date)}
            </span>
            <span className={`tabular text-[14px] font-medium leading-none ${isSelected ? 'text-accent' : 'text-ink'}`}>
              {date.getDate()}
            </span>
            <span
              className={`tabular text-[9px] font-medium leading-none ${count > 0 ? 'text-ink-2' : 'text-transparent'}`}
            >
              {count > 0 ? count : '·'}
            </span>
          </button>
        )
      })}
    </div>
  )
}
