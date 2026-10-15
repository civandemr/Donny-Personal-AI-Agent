import type { ComponentProps } from 'react'
import { MiniView } from '../views/MiniView'
import { FocusView } from '../views/FocusView'
import { WorkspaceView } from '../views/WorkspaceView'
import type { Surface } from './mode'
import type { DonnyCoreState } from '../lib/coreState'
import type { WorkspacePage } from '../lib/navigation'

type WorkspaceProps = ComponentProps<typeof WorkspaceView>

interface ModeRouterProps {
  surface: Surface
  coreState?: DonnyCoreState
  actionsOpen: boolean
  onToggleActions: () => void
  onOpenFocus: () => void
  onOpenWorkspace: () => void
  onOpenPage: (page: WorkspacePage) => void
  workspace: Omit<WorkspaceProps, 'onOpenConversation'>
}

/** Routes the approved Mini alongside the unified conversation and Workspace surfaces. */
export function ModeRouter({
  surface,
  coreState = 'idle',
  actionsOpen,
  onToggleActions,
  onOpenFocus,
  onOpenWorkspace,
  onOpenPage,
  workspace
}: ModeRouterProps) {
  if (surface === 'mini') {
    return (
      <MiniView
        onNewTask={workspace.onNewTask}
        onOpenWorkspace={onOpenWorkspace}
        actionsOpen={actionsOpen}
        onToggleActions={onToggleActions}
        onEdit={workspace.onEditTask}
        onDelete={workspace.onDeleteTask}
        onOpenChat={onOpenFocus}
        coreState={coreState}
      />
    )
  }
  if (surface === 'focus') return <FocusView onOpenPage={onOpenPage} />
  return <WorkspaceView {...workspace} onOpenConversation={onOpenFocus} />
}
