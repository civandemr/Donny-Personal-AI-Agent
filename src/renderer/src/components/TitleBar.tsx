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
      <div className="app-no-drag flex items-center gap-2">
        <button
          type="button"
          title="Hide"
          onClick={() => window.donny.window.hide()}
          className="group flex h-3 w-3 items-center justify-center rounded-full bg-[#ff5f57]"
        >
          <span className="opacity-0 group-hover:opacity-100 text-[8px] leading-none text-[#5a0000]">✕</span>
        </button>
        <button
          type="button"
          title="Minimize"
          onClick={() => window.donny.window.minimize()}
          className="group flex h-3 w-3 items-center justify-center rounded-full bg-[#febc2e]"
        >
          <span className="opacity-0 group-hover:opacity-100 text-[8px] leading-none text-[#6b4b00]">−</span>
        </button>
        <button
          type="button"
          title="Expand"
          onClick={() => window.donny.window.toggleMaximize()}
          className="group flex h-3 w-3 items-center justify-center rounded-full bg-[#28c840]"
        >
          <span className="opacity-0 group-hover:opacity-100 text-[8px] leading-none text-[#003b06]">+</span>
        </button>
      </div>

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
          onClick={onCollapse}
          className="flex h-7 w-7 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-white/[0.06] hover:text-ink"
        >
          <ChevronDownIcon width={14} height={14} />
        </button>
        <button
          type="button"
          title={prefs.alwaysOnTop ? 'Disable always on top' : 'Keep on top'}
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
