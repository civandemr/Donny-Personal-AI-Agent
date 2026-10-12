import { useMemo } from 'react'
import { useStore } from '../store'
import { overdueTasks, dueTodayTasks } from '../lib/tasks'
import { ChevronUpIcon, PlusIcon } from './Icon'
import { Dot } from './ui'
import { APP_DISPLAY_NAME, IS_DEV } from '../lib/runtime'

interface CollapsedBarProps {
  onExpand: () => void
  onAddTask: () => void
}

export function CollapsedBar({ onExpand, onAddTask }: CollapsedBarProps) {
  const { tasks } = useStore()
  const dueCount = useMemo(
    () => overdueTasks(tasks).length + dueTodayTasks(tasks).length,
    [tasks]
  )

  return (
    <div className="app-drag flex h-full w-full items-center gap-3 px-3">
      <div className="flex h-3 items-center gap-2">
        <button
          type="button"
          title="Hide"
          onClick={() => window.donny.window.hide()}
          className="app-no-drag group flex h-3 w-3 items-center justify-center rounded-full bg-[#ff5f57]"
        >
          <span className="opacity-0 group-hover:opacity-100 text-[8px] leading-none text-[#5a0000]">
            ✕
          </span>
        </button>
        <button
          type="button"
          title="Minimize"
          onClick={() => window.donny.window.minimize()}
          className="app-no-drag group flex h-3 w-3 items-center justify-center rounded-full bg-[#febc2e]"
        >
          <span className="opacity-0 group-hover:opacity-100 text-[8px] leading-none text-[#6b4b00]">
            −
          </span>
        </button>
      </div>

      <span className="text-[12px] font-semibold tracking-tight text-ink-2">
        {APP_DISPLAY_NAME}
      </span>
      {IS_DEV && (
        <span className="rounded-full bg-[#fbbf24]/20 px-1.5 py-px text-[9px] font-bold uppercase tracking-wide text-[#fbbf24]">
          DEV
        </span>
      )}

      <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium text-ink-2">
        <Dot color={dueCount > 0 ? 'var(--color-accent)' : '#64646f'} size={6} />
        <span className="tabular">
          {dueCount > 0 ? `${dueCount} due` : 'All clear'}
        </span>
      </span>

      <div className="flex-1" />

      <button
        type="button"
        title="New task"
        onClick={onAddTask}
        className="app-no-drag flex h-6 w-6 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-white/[0.06] hover:text-ink"
      >
        <PlusIcon width={14} height={14} />
      </button>

      <button
        type="button"
        title="Expand"
        onClick={onExpand}
        className="app-no-drag flex h-6 items-center gap-1 rounded-lg bg-accent px-2 text-[11px] font-medium text-white transition-colors hover:bg-accent-strong"
      >
        <ChevronUpIcon width={13} height={13} />
        <span>Expand</span>
      </button>
    </div>
  )
}
