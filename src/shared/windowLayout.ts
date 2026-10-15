export type NativeWindowLayout = 'mini' | 'mini-panel' | 'chat' | 'workspace' | 'collapsed'
export interface NativeLayoutState {
  layout: NativeWindowLayout
  miniPanelOpen: boolean
}
export const MINI_WIDTH = 390
/** At or above this width, an explicit Workspace presentation shows the Workspace surface. */
export const WORKSPACE_MIN_WIDTH = 760
// Approved Mini: 26px integrated controls + 66px presence.
export const MINI_HEIGHT = 92
export const MINI_PANEL_HEIGHT = 376
export const MINI_EDITOR_HEIGHT = 640
export const COLLAPSED_HEIGHT = 48

export function isWindowPresentation(value: unknown): value is 'mini' | 'workspace' {
  return value === 'mini' || value === 'workspace'
}
