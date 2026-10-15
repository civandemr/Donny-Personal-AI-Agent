import { NativeWindowControls } from '../shell/NativeWindowControls'
import { useStore } from '../store'
import { PinIcon, ChevronDownIcon } from './Icon'
import { DonnyCore } from './DonnyCore'
import type { DonnyCoreState } from '../lib/coreState'
import { APP_DISPLAY_NAME, IS_DEV } from '../lib/runtime'

interface TitleBarProps {
  presence?: boolean
  onTogglePresentation?: () => void
  onCollapse: () => void
  onOpenChat: () => void
  assistantOpen?: boolean
  onToggleAssistant?: () => void
  coreState?: DonnyCoreState
}

/**
 * Labelled control that toggles the existing right-side assistant panel. The
 * Donny mark plus "Assistant" make the control's purpose obvious. Presentation
 * only — it reuses the panel's own open state.
 */
export function AssistantPanelToggle({ open, onToggle, coreState = 'idle' }: { open: boolean; onToggle: () => void; coreState?: DonnyCoreState }) {
  const label = open ? 'Hide Assistant' : 'Show Assistant'
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={open}
      onClick={onToggle}
      className="donny-assistant-button app-no-drag"
    >
      <span className="donny-assistant-mark" aria-hidden="true">
        <DonnyCore size={18} state={coreState} />
      </span>
      <span className="donny-assistant-label">Assistant</span>
    </button>
  )
}

export function TitleBar({ onCollapse, onTogglePresentation, presence = false, assistantOpen = false, onToggleAssistant, coreState }: TitleBarProps) {
  const { prefs, setAlwaysOnTop } = useStore()

  if (presence) return (
    <div className="mini-chrome app-drag">
      <NativeWindowControls />
      <div className="mini-chrome-space" />
      {IS_DEV && <span className="mini-dev-marker">DEV</span>}
      <button type="button" className="mini-chrome-button app-no-drag"
        aria-label={prefs.alwaysOnTop ? 'Disable always on top' : 'Keep on top'}
        title={prefs.alwaysOnTop ? 'Disable always on top' : 'Keep on top'}
        aria-pressed={prefs.alwaysOnTop} onClick={() => void setAlwaysOnTop(!prefs.alwaysOnTop)}>
        <PinIcon width={12} height={12} />
      </button>
      <button type="button" className="mini-chrome-button app-no-drag" title="Collapse to bar" aria-label="Collapse to bar" onClick={onCollapse}>
        <span aria-hidden="true">−</span>
      </button>
    </div>
  )

  return (
    <div className={`app-drag flex h-11 shrink-0 items-center gap-3 px-3 ${presence ? 'mini-chrome' : 'border-b border-line'}`}>
      <NativeWindowControls />

      {!presence && <span className="text-[12px] font-semibold tracking-tight text-ink-2">
        {APP_DISPLAY_NAME}
      </span>}
      {IS_DEV && (
        <span className="rounded-full bg-[#fbbf24]/20 px-1.5 py-px text-[9px] font-bold uppercase tracking-wide text-[#fbbf24]">
          DEV
        </span>
      )}

      <div className="flex-1" />

      <div className="app-no-drag flex items-center gap-1">
        <button type="button" onClick={onTogglePresentation}
          title={presence ? 'Open workspace' : 'Return to Mini'}
          aria-label={presence ? 'Open workspace' : 'Return to Mini'}
          className="h-7 rounded-lg px-2 text-[10px] text-ink-3 hover:bg-white/[0.06] hover:text-ink">
          {presence ? 'Workspace' : 'Mini'}
        </button>
        <button
          type="button"
          title="Collapse to bar"
          aria-label="Collapse to bar"
          onClick={onCollapse}
          className="flex h-7 w-7 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-white/[0.06] hover:text-ink"
        >
          <ChevronDownIcon width={14} height={14} />
        </button>
        <button
          type="button"
          title={prefs.alwaysOnTop ? 'Disable always on top' : 'Keep on top'}
          aria-label={prefs.alwaysOnTop ? 'Disable always on top' : 'Keep on top'}
          aria-pressed={prefs.alwaysOnTop}
          onClick={() => void setAlwaysOnTop(!prefs.alwaysOnTop)}
          className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
            prefs.alwaysOnTop
              ? 'bg-accent-soft text-accent'
              : 'text-ink-3 hover:bg-white/[0.06] hover:text-ink'
          }`}
        >
          <PinIcon width={14} height={14} />
        </button>
        {!presence && onToggleAssistant && (
          <AssistantPanelToggle open={assistantOpen} onToggle={onToggleAssistant} coreState={coreState} />
        )}
      </div>
    </div>
  )
}
