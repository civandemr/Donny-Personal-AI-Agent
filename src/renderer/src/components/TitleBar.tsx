import { NativeWindowControls } from '../shell/NativeWindowControls'
import { useStore } from '../store'
import { PinIcon, ChevronDownIcon, SparkleIcon } from './Icon'
import { APP_DISPLAY_NAME, IS_DEV } from '../lib/runtime'

interface TitleBarProps {
  onCollapse: () => void
  onOpenChat: () => void
}

export function TitleBar({ onCollapse, onOpenChat }: TitleBarProps) {
  const { prefs, setAlwaysOnTop } = useStore()

  return (
    <div className="app-drag flex h-11 shrink-0 items-center gap-3 border-b border-line px-3">
      <NativeWindowControls />

      <span className="text-[12px] font-semibold tracking-tight text-ink-2">
        {APP_DISPLAY_NAME}
      </span>
      {IS_DEV && (
        <span className="rounded-full bg-[#fbbf24]/20 px-1.5 py-px text-[9px] font-bold uppercase tracking-wide text-[#fbbf24]">
          DEV
        </span>
      )}

      <div className="flex-1" />

      <div className="app-no-drag flex items-center gap-1">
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
        <button
          type="button"
          title="Ask Donny"
          onClick={onOpenChat}
          className="flex h-7 items-center gap-1 rounded-lg bg-accent px-2.5 text-[12px] font-medium text-white transition-colors hover:bg-accent-strong"
        >
          <SparkleIcon width={13} height={13} />
          <span>Ask Donny</span>
        </button>
      </div>
    </div>
  )
}
