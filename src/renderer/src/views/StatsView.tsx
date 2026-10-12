import { useMemo } from 'react'
import type { Priority } from '@shared/types'
import { useStore } from '../store'
import { PRIORITY_LABELS, dashboardTasks, todayProgress, countDueWithin } from '../lib/tasks'
import { PRIORITY_COLORS } from '../components/TaskRow'
import { ProgressBar } from '../components/ui'

const PRIORITY_ORDER: Priority[] = ['urgent', 'high', 'medium', 'low']

export function StatsView() {
  const { tasks, courses } = useStore()

  const stats = useMemo(() => {
    const scoped = dashboardTasks(tasks)
    const total = scoped.length
    const completed = scoped.filter((t) => t.completed).length
    const open = total - completed
    const rate = total === 0 ? 0 : Math.round((completed / total) * 100)

    const byPriority = PRIORITY_ORDER.map((p) => ({
      priority: p,
      count: scoped.filter((t) => t.priority === p && !t.completed).length
    }))

    const byCourse = courses
      .map((c) => ({
        course: c,
        open: scoped.filter((t) => t.courseId === c.id && !t.completed).length
      }))
      .filter((x) => x.open > 0)
      .sort((a, b) => b.open - a.open)

    return {
      total,
      completed,
      open,
      rate,
      byPriority,
      byCourse,
      dueThisWeek: countDueWithin(scoped, 7),
      today: todayProgress(tasks)
    }
  }, [tasks, courses])

  const maxPriority = Math.max(1, ...stats.byPriority.map((p) => p.count))
  const maxCourse = Math.max(1, ...stats.byCourse.map((c) => c.open))

  const cards = [
    { label: 'Open', value: stats.open },
    { label: 'Completed', value: stats.completed },
    { label: 'Due this week', value: stats.dueThisWeek },
    { label: 'Total', value: stats.total }
  ]

  return (
    <div className="h-full overflow-y-auto p-5">
      <h2 className="mb-4 text-[15px] font-semibold text-ink">Statistics</h2>

      <div className="grid grid-cols-4 gap-2.5">
        {cards.map((c) => (
          <div key={c.label} className="rounded-2xl border border-line bg-surface p-3.5">
            <p className="tabular text-[20px] font-semibold text-ink">{c.value}</p>
            <p className="mt-0.5 text-[11px] text-ink-3">{c.label}</p>
          </div>
        ))}
      </div>

      <div className="mt-4 space-y-3 rounded-2xl border border-line bg-surface p-3.5">
        <div className="flex items-center gap-3">
          <div className="flex-1">
            <p className="mb-1.5 text-[12px] font-medium text-ink-2">
              Today
              <span className="ml-1.5 text-[11px] text-ink-3">
                {stats.today.total === 0
                  ? 'no tasks due'
                  : `${stats.today.completed} of ${stats.today.total} done`}
              </span>
            </p>
            <ProgressBar value={stats.today.percent} />
          </div>
          <span className="tabular text-[16px] font-semibold text-ink">
            {stats.today.percent}%
          </span>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex-1">
            <p className="mb-1.5 text-[12px] font-medium text-ink-2">Overall</p>
            <ProgressBar value={stats.rate} />
          </div>
          <span className="tabular text-[16px] font-semibold text-ink">{stats.rate}%</span>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-line bg-surface p-4">
          <h3 className="mb-3 text-[12px] font-semibold text-ink-2">Open tasks by priority</h3>
          <div className="space-y-2.5">
            {stats.byPriority.map((p) => (
              <div key={p.priority} className="flex items-center gap-2.5">
                <span className="w-16 text-[11px] font-medium text-ink-3">
                  {PRIORITY_LABELS[p.priority]}
                </span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${(p.count / maxPriority) * 100}%`,
                      backgroundColor: PRIORITY_COLORS[p.priority]
                    }}
                  />
                </div>
                <span className="tabular w-5 text-right text-[11px] text-ink-2">{p.count}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-4">
          <h3 className="mb-3 text-[12px] font-semibold text-ink-2">Open tasks by course</h3>
          {stats.byCourse.length === 0 ? (
            <p className="text-[12px] text-ink-3">No open course tasks</p>
          ) : (
            <div className="space-y-2.5">
              {stats.byCourse.map((c) => (
                <div key={c.course.id} className="flex items-center gap-2.5">
                  <span className="w-24 truncate text-[11px] font-medium text-ink-3">
                    {c.course.code}
                  </span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${(c.open / maxCourse) * 100}%`,
                        backgroundColor: c.course.color
                      }}
                    />
                  </div>
                  <span className="tabular w-5 text-right text-[11px] text-ink-2">{c.open}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
