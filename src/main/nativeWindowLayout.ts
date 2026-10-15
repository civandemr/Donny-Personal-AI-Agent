import type { BrowserWindow, Rectangle } from 'electron'
import {
  COLLAPSED_HEIGHT, MINI_HEIGHT, MINI_WIDTH, MINI_PANEL_HEIGHT, MINI_EDITOR_HEIGHT, WORKSPACE_MIN_WIDTH,
  type NativeLayoutState, type NativeWindowLayout
} from '../shared/windowLayout'

type Rect = Rectangle
interface Persistence {
  workspace(): Rect | null
  saveWorkspace(bounds: Rect): void
  read(key: string): string | null
  write(key: string, value: string): void
}
interface Snapshot { layout: NativeWindowLayout; bounds: Rect; maximized?: boolean }
const UNLIMITED = 100000
const same = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height

/** One native owner for constraints, transitions, and bounds persistence. */
export class NativeWindowLayoutController {
  private layout: NativeWindowLayout = 'mini'
  private workspace: Rect
  private mini: Rect
  private panelOpen = false
  private editorOpen = false
  private beforeChat: Snapshot | null = null
  private beforeCollapse: Snapshot | null = null
  private applied: Rect | null = null
  private changing = false

  constructor(
    private win: BrowserWindow,
    private prefs: Persistence,
    private workArea: (bounds: Rect) => Rect,
    private publish: (state: NativeLayoutState) => void
  ) {
    this.workspace = prefs.workspace() ?? { x: 80, y: 80, width: 1040, height: 720 }
    this.mini = { x: this.workspace.x, y: this.workspace.y, width: MINI_WIDTH, height: MINI_HEIGHT }
    try {
      const saved = JSON.parse(prefs.read('miniWindowBounds') ?? 'null')
      if (saved && ['x', 'y', 'width'].every((key) => Number.isFinite(saved[key]))) {
        this.mini = { x: saved.x, y: saved.y, width: Math.max(320, Math.min(500, saved.width)), height: MINI_HEIGHT }
      }
    } catch { /* Missing/malformed optional preferences fall back to the workspace anchor. */ }
  }

  get state(): NativeLayoutState { return { layout: this.layout, miniPanelOpen: this.panelOpen } }

  initialize(): void {
    const workspace = this.prefs.read('windowPresentation') === 'workspace'
    this.apply(workspace ? 'workspace' : 'mini', workspace ? this.preferredWorkspace() : this.mini)
  }

  /**
   * Workspace orientation must never resolve to the conversation surface, so a
   * stored/observed Workspace width below the surface threshold is widened. The
   * stored preference itself is left intact.
   */
  private preferredWorkspace(): Rect {
    return { ...this.workspace, width: Math.max(this.workspace.width, WORKSPACE_MIN_WIDTH) }
  }

  private fit(bounds: Rect): Rect {
    const area = this.workArea(bounds)
    const width = Math.min(bounds.width, area.width)
    const height = Math.min(bounds.height, area.height)
    return { width, height, x: Math.min(Math.max(bounds.x, area.x), area.x + area.width - width), y: Math.min(Math.max(bounds.y, area.y), area.y + area.height - height) }
  }

  private apply(layout: NativeWindowLayout, requested: Rect): void {
    this.changing = true
    try {
      this.layout = layout
      if (this.win.isMaximized()) this.win.unmaximize()
      const area = this.workArea(requested)
      const minimum = layout === 'workspace' ? [520, 360] : layout === 'chat' ? [760, 560] : [320, requested.height]
      const bounds = this.fit({ ...requested, width: Math.max(requested.width, Math.min(minimum[0], area.width)), height: Math.max(requested.height, Math.min(minimum[1], area.height)) })
      // Release both old constraints before applying the new, display-clamped set.
      this.win.setMinimumSize(1, 1)
      this.win.setMaximumSize(UNLIMITED, UNLIMITED)
      this.applied = bounds
      this.win.setBounds(bounds)
      this.win.setMinimumSize(Math.min(minimum[0], area.width), Math.min(minimum[1], area.height))
      const compact = layout === 'mini' || layout === 'mini-panel'
      this.win.setMaximumSize(compact ? Math.min(500, area.width) : UNLIMITED,
        compact || layout === 'collapsed' ? bounds.height : UNLIMITED)
      this.publish(this.state)
    } finally { this.changing = false }
  }

  /** Called on native move/resize. Programmatic bounds do not feed back into policy. */
  remember(): void {
    if (this.changing || this.win.isDestroyed()) return
    const bounds = this.win.getBounds()
    if (this.applied && same(bounds, this.applied)) return
    if (this.layout === 'workspace') {
      // A sub-threshold Workspace window is really showing the conversation
      // surface; keep the user's last real Workspace dimensions as preferred.
      const next = this.win.isMaximized() ? this.win.getNormalBounds() : bounds
      if (next.width >= WORKSPACE_MIN_WIDTH) {
        this.workspace = next
        this.prefs.saveWorkspace(next)
      }
    } else if (this.layout === 'mini' || this.layout === 'mini-panel') {
      this.mini = { ...bounds, height: MINI_HEIGHT }
      this.prefs.write('miniWindowBounds', JSON.stringify(this.mini))
    }
  }

  private snapshot(): Snapshot {
    const maximized = this.win.isMaximized()
    return { layout: this.layout, bounds: maximized ? this.win.getNormalBounds() : this.win.getBounds(), maximized }
  }

  private restore(previous: Snapshot): void {
    this.apply(previous.layout, previous.bounds)
    if (previous.maximized) this.win.maximize()
  }

  setPresentation(presentation: 'mini' | 'workspace'): void {
    const isWorkspace = presentation === 'workspace'
    // A Workspace window dragged below the surface threshold still reports the
    // Workspace layout while rendering the conversation. Selecting a Workspace
    // destination must widen it back so the requested page is actually shown.
    const widenNarrowWorkspace = isWorkspace && this.layout === 'workspace' && this.win.getBounds().width < WORKSPACE_MIN_WIDTH
    if (this.layout === presentation && !widenNarrowWorkspace && !(presentation === 'mini' && this.panelOpen)) return
    this.remember()
    // Preserve the previous workspace even before its debounce has fired.
    if (this.layout === 'workspace' && this.win.getBounds().width >= WORKSPACE_MIN_WIDTH) {
      this.workspace = this.win.isMaximized() ? this.win.getNormalBounds() : this.win.getBounds()
      this.prefs.saveWorkspace(this.workspace)
    }
    this.beforeChat = null
    this.beforeCollapse = null
    this.panelOpen = false
    this.editorOpen = false
    this.prefs.write('windowPresentation', presentation)
    this.apply(presentation, isWorkspace ? this.preferredWorkspace() : this.mini)
  }

  setPanel(open: boolean): void {
    if (!['mini', 'mini-panel'].includes(this.layout) || open === this.panelOpen) return
    this.remember()
    this.panelOpen = open
    this.resizeMini()
  }

  setEditor(open: boolean): void {
    if (!['mini', 'mini-panel'].includes(this.layout) || open === this.editorOpen) return
    this.remember()
    this.editorOpen = open
    this.resizeMini()
  }

  private resizeMini(): void {
    const height = this.editorOpen ? MINI_EDITOR_HEIGHT : this.panelOpen ? MINI_PANEL_HEIGHT : MINI_HEIGHT
    this.apply(height === MINI_HEIGHT ? 'mini' : 'mini-panel', { ...this.mini, height })
  }

  setChat(enabled: boolean): void {
    if (enabled) {
      if (this.layout === 'chat' || this.layout === 'collapsed') return
      this.remember()
      this.beforeChat = this.snapshot()
      this.apply('chat', { ...this.beforeChat.bounds, width: Math.max(760, this.beforeChat.bounds.width), height: Math.max(560, this.beforeChat.bounds.height) })
      if (this.beforeChat.maximized) this.win.maximize()
    } else if (this.layout === 'chat' && this.beforeChat) {
      const previous = this.beforeChat
      this.beforeChat = null
      this.restore(previous)
    }
  }

  collapse(): void {
    if (this.layout === 'collapsed') return
    this.setChat(false)
    this.remember()
    // Editors are dismissed on collapse; panel intent survives independently.
    if (this.editorOpen) { this.editorOpen = false; this.resizeMini() }
    this.beforeCollapse = this.snapshot()
    this.apply('collapsed', { ...this.beforeCollapse.bounds, height: COLLAPSED_HEIGHT })
  }

  expand(): void {
    if (this.layout !== 'collapsed') return
    const previous = this.beforeCollapse ?? { layout: 'mini' as const, bounds: this.mini }
    // Follow a collapsed bar dragged to another location/display.
    const current = this.win.getBounds()
    this.beforeCollapse = null
    if (previous.layout === 'mini' || previous.layout === 'mini-panel') this.mini = { ...this.mini, x: current.x, y: current.y }
    this.restore({ ...previous, bounds: { ...previous.bounds, x: current.x, y: current.y } })
  }

  toggleMaximize(): void {
    if (this.layout === 'collapsed') return
    if (this.layout === 'mini' || this.layout === 'mini-panel') this.setPresentation('workspace')
    if (this.win.isMaximized()) this.win.unmaximize()
    else this.win.maximize()
  }

  /** Re-clamp on display removal/work-area changes, without changing presentation. */
  displayChanged(): void {
    if (this.win.isDestroyed()) return
    this.remember()
    const maximized = this.win.isMaximized()
    const current = maximized ? this.win.getNormalBounds() : this.win.getBounds()
    const preferred = this.layout === 'mini' ? { ...this.mini, height: MINI_HEIGHT }
      : this.layout === 'mini-panel' ? { ...this.mini, height: this.editorOpen ? MINI_EDITOR_HEIGHT : MINI_PANEL_HEIGHT }
      : current
    this.apply(this.layout, preferred)
    if (maximized) this.win.maximize()
  }
}
