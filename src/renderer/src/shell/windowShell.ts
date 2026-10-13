import type { NativeLayoutState } from '@shared/windowLayout'
import type { DonnyAPI } from '@shared/api'
import type { RequestedMode, WindowDimensions } from './mode'

type WindowBridge = DonnyAPI['window']
export interface ShellState extends WindowDimensions, NativeLayoutState {
  collapsed: boolean
  chatOpen: boolean
  chatMounted: boolean
  requestedMode: RequestedMode
}

/** Renderer-only state. No bounds writes, persistent preferences, or resize IPC. */
export function createWindowShell(bridge: WindowBridge, viewport: Pick<Window, 'innerWidth' | 'innerHeight' | 'addEventListener' | 'removeEventListener'>) {
  let state: ShellState = {
    width: viewport.innerWidth, height: viewport.innerHeight,
    layout: 'mini', miniPanelOpen: false,
    collapsed: false, chatOpen: false, chatMounted: false, requestedMode: 'auto'
  }
  const listeners = new Set<() => void>()
  let revision = 0
  let stop: (() => void) | undefined
  const update = (patch: Partial<ShellState>) => {
    if (Object.entries(patch).every(([key, value]) => state[key as keyof ShellState] === value)) return
    state = { ...state, ...patch }
    listeners.forEach((listener) => listener())
  }
  const collapsedChanged = (collapsed: boolean) => {
    revision++
    update(collapsed ? { collapsed, chatOpen: false } : { collapsed })
  }
  const layoutChanged = (native: NativeLayoutState) => {
    revision++
    update({ ...native, collapsed: native.layout === 'collapsed', chatOpen: native.layout === 'chat',
      chatMounted: state.chatMounted || native.layout === 'chat' })
  }
  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    start() {
      if (stop) return stop
      let active = true
      const resize = () => update({ width: viewport.innerWidth, height: viewport.innerHeight })
      viewport.addEventListener('resize', resize)
      const unsubscribe = bridge.onCollapsedChange(collapsedChanged)
      const unsubscribeLayout = bridge.onLayoutChange(layoutChanged)
      const initialRevision = revision
      // Subscribe first; a late snapshot must never undo a newer event/action.
      void bridge.getState().then((snapshot) => {
        if (active && revision === initialRevision) layoutChanged(snapshot)
      }).catch(() => { /* Keep event-driven state if the initial snapshot fails. */ })
      resize()
      stop = () => {
        if (!active) return
        active = false
        viewport.removeEventListener('resize', resize)
        unsubscribe()
        unsubscribeLayout()
        stop = undefined
      }
      return stop
    },
    actions: {
      collapse() {
        if (state.collapsed) return
        collapsedChanged(true)
        // Main process exits chat and restores pre-chat bounds before collapsing.
        bridge.collapse()
      },
      expand() { bridge.expand() },
      openChat() {
        if (state.collapsed || state.chatOpen) return
        revision++
        update({ chatMounted: true, chatOpen: true })
        bridge.setChatLayout(true)
      },
      closeChat() {
        if (!state.chatOpen) return
        revision++
        update({ chatOpen: false })
        bridge.setChatLayout(false)
      },
      setMiniPanel(open: boolean) { revision++; bridge.setMiniPanel(open) },
      setMiniEditor(open: boolean) { bridge.setMiniEditor(open) },
      setPresentation(value: 'mini' | 'workspace') { revision++; bridge.setPresentation(value) },
      // Reserved integration point; no new UI or persistence in Phase 1.
      requestMode(requestedMode: RequestedMode) { update({ requestedMode }) }
    }
  }
}
