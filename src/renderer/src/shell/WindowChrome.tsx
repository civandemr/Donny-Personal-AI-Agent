import { TitleBar } from '../components/TitleBar'
import { CollapsedBar } from '../components/CollapsedBar'

interface WindowChromeProps {
  collapsed: boolean
  onCollapse: () => void
  onExpand: () => void
  onOpenChat: () => void
  onAddTask: () => void
}

/** Exactly one chrome presentation, reusing all existing window operations. */
export function WindowChrome({ collapsed, ...actions }: WindowChromeProps) {
  return collapsed
    ? <CollapsedBar onExpand={actions.onExpand} onAddTask={actions.onAddTask} />
    : <TitleBar onCollapse={actions.onCollapse} onOpenChat={actions.onOpenChat} />
}
