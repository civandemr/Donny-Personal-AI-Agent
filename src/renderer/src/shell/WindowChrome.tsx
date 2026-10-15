import type { DonnyCoreState } from '../lib/coreState'
import { TitleBar } from '../components/TitleBar'
import { CollapsedBar } from '../components/CollapsedBar'

interface WindowChromeProps {
  coreState?: DonnyCoreState
  collapsed: boolean
  presence?: boolean
  onTogglePresentation?: () => void
  onCollapse: () => void
  onExpand: () => void
  onOpenChat: () => void
  onAddTask: () => void
  assistantOpen?: boolean
  onToggleAssistant?: () => void
}

/** Exactly one chrome presentation, reusing all existing window operations. */
export function WindowChrome({ collapsed, presence, coreState, ...actions }: WindowChromeProps) {
  return collapsed
    ? <CollapsedBar coreState={coreState} onExpand={actions.onExpand} onAddTask={actions.onAddTask} />
    : <TitleBar
        onTogglePresentation={actions.onTogglePresentation}
        presence={presence}
        onCollapse={actions.onCollapse}
        onOpenChat={actions.onOpenChat}
        assistantOpen={actions.assistantOpen}
        onToggleAssistant={actions.onToggleAssistant}
        coreState={coreState}
      />
}
