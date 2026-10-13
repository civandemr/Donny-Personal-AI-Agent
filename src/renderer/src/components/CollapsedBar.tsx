import { NativeWindowControls } from '../shell/NativeWindowControls'
import { useMemo } from 'react'
import { useStore } from '../store'
import { overdueTasks, dueTodayTasks } from '../lib/tasks'
import { ChevronUpIcon, PlusIcon } from './Icon'
import { DonnyCore } from './DonnyCore'
import type { DonnyCoreState } from '../lib/coreState'
import { APP_DISPLAY_NAME, IS_DEV } from '../lib/runtime'

interface CollapsedBarProps {
  coreState?: DonnyCoreState
  onExpand: () => void
  onAddTask: () => void
}

export function CollapsedBar({ onExpand, onAddTask, coreState = 'idle' }: CollapsedBarProps) {
  const { tasks } = useStore()
  const dueCount = useMemo(
    () => overdueTasks(tasks).length + dueTodayTasks(tasks).length,
    [tasks]
  )

  return (
    <div className="mini-rest app-drag">
      <NativeWindowControls collapsed />
      <DonnyCore size={24} state={coreState} />
      <span className="mini-rest-name" aria-label={APP_DISPLAY_NAME}>Donny {IS_DEV && <span className="mini-dev-marker">DEV</span>}</span>
      <span className="mini-rest-due">{dueCount > 0 ? `${dueCount} due` : 'All clear'}</span>
      <button type="button" title="New task" aria-label="New task" onClick={onAddTask} className="mini-rest-add app-no-drag">
        <PlusIcon width={14} height={14} />
      </button>
      <button type="button" title="Expand" onClick={onExpand} className="mini-rest-expand app-no-drag">
        <ChevronUpIcon width={13} height={13} /><span>Expand</span>
      </button>
    </div>
  )
}
