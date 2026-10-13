/** Shared traffic lights. Collapse/expand remain in their existing chrome positions. */
export function NativeWindowControls({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <div className={collapsed ? 'native-window-controls flex h-3 items-center gap-2' : 'native-window-controls app-no-drag flex items-center gap-2'}>
      <button
        type="button"
        title="Hide"
        aria-label="Hide window"
        onClick={() => window.donny.window.hide()}
        className={`${collapsed ? 'app-no-drag ' : ''}group flex h-3 w-3 items-center justify-center rounded-full bg-[#ff5f57]`}
      >
        <span aria-hidden="true" className="opacity-0 group-hover:opacity-100 text-[8px] leading-none text-[#5a0000]">✕</span>
      </button>
      <button
        type="button"
        title="Minimize"
        aria-label="Minimize window"
        onClick={() => window.donny.window.minimize()}
        className={`${collapsed ? 'app-no-drag ' : ''}group flex h-3 w-3 items-center justify-center rounded-full bg-[#febc2e]`}
      >
        <span aria-hidden="true" className="opacity-0 group-hover:opacity-100 text-[8px] leading-none text-[#6b4b00]">−</span>
      </button>
      {!collapsed && (
        <button
          type="button"
          title="Expand"
          aria-label="Toggle maximize window"
          onClick={() => window.donny.window.toggleMaximize()}
          className="group flex h-3 w-3 items-center justify-center rounded-full bg-[#28c840]"
        >
          <span aria-hidden="true" className="opacity-0 group-hover:opacity-100 text-[8px] leading-none text-[#003b06]">+</span>
        </button>
      )}
    </div>
  )
}
