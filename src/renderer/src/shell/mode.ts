import { WORKSPACE_MIN_WIDTH, type NativeWindowLayout } from '../../../shared/windowLayout'

/** Existing presentations, not the future product experiences. */
export type LegacyLayout = 'mini' | 'medium' | 'full'
export type ExperienceMode = 'mini' | 'focus' | 'workspace'
export type RequestedMode = 'auto' | ExperienceMode
export interface WindowDimensions { width: number; height: number }

/**
 * The two first-class surfaces plus the preserved Mini. Focus is the
 * conversation-centred layout; Workspace is the productivity layout. Narrow
 * Workspace windows fall back to Focus so the two are one responsive app.
 */
export type Surface = 'mini' | 'focus' | 'workspace'

export function resolveSurface(layout: NativeWindowLayout, chatOpen: boolean, width: number): Surface {
  if (layout === 'mini' || layout === 'mini-panel') return 'mini'
  if (layout === 'chat' || chatOpen) return 'focus'
  return width < WORKSPACE_MIN_WIDTH ? 'focus' : 'workspace'
}

/** Single width policy. Height continues to be constrained by the main process. */
export function resolveMode(dimensions: WindowDimensions, requested: RequestedMode = 'auto') {
  const layout: LegacyLayout = dimensions.width < 520 ? 'mini' : dimensions.width < 980 ? 'medium' : 'full'
  const capacity: ExperienceMode = layout === 'mini' ? 'mini' : layout === 'medium' ? 'focus' : 'workspace'
  const order: ExperienceMode[] = ['mini', 'focus', 'workspace']
  const effective = requested === 'auto' ? capacity : order[Math.min(order.indexOf(requested), order.indexOf(capacity))]
  // The legacy router deliberately uses layout, not effective. New experiences
  // need their own reviewed sizing/height policies and implementations first.
  return { layout, requested, capacity, effective, constrained: requested !== 'auto' && effective !== requested }
}

/** Native presentation selects the view; width only adapts an explicit Workspace. */
export function resolveNativeMode(dimensions: WindowDimensions, native: import('@shared/windowLayout').NativeWindowLayout) {
  const base = resolveMode(dimensions)
  const layout: LegacyLayout = native === 'workspace' || native === 'chat'
    ? dimensions.width < 980 ? 'medium' : 'full' : 'mini'
  return { ...base, layout }
}
