import type { DonnyCoreState } from '../lib/coreState'
import type { ComponentProps } from 'react'
import { MiniView } from '../views/MiniView'
import { MediumView } from '../views/MediumView'
import { FullView } from '../views/FullView'
import type { LegacyLayout } from './mode'

type ModeRouterProps = ComponentProps<typeof FullView> & { layout: LegacyLayout; coreState?: DonnyCoreState; onOpenWorkspace: () => void; actionsOpen: boolean; onToggleActions: () => void }

/** Mini Presence alongside the unchanged medium/full presentations. */
export function ModeRouter({ layout, coreState = 'idle', actionsOpen, onToggleActions, onOpenWorkspace, ...props }: ModeRouterProps) {
  if (layout === 'mini') return <MiniView onNewTask={props.onNewTask} onOpenWorkspace={onOpenWorkspace} actionsOpen={actionsOpen} onToggleActions={onToggleActions} onEdit={props.onEditTask} onDelete={props.onDeleteTask} onOpenChat={props.onOpenChat} coreState={coreState} />
  if (layout === 'medium') return <MediumView selectedDate={props.selectedDate} onSelectDate={props.onSelectDate} onEdit={props.onEditTask} onDelete={props.onDeleteTask} />
  return <FullView {...props} />
}
