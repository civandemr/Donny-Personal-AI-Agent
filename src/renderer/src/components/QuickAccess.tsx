import { useCallback, useEffect, useState } from 'react'
import type { Shortcut } from '@shared/types'
import { Modal } from './Modal'
import { Button } from './ui'
import {
  ExternalIcon,
  GearIcon,
  GitHubIcon,
  GradCapIcon,
  PlusIcon,
  TrashIcon,
  ChevronUpIcon,
  ChevronDownIcon
} from './Icon'

const AVATAR_COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6']

function colorFor(seed: string): string {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0
  return AVATAR_COLORS[h % AVATAR_COLORS.length]
}

export function ShortcutIcon({ shortcut, size = 16 }: { shortcut: Shortcut; size?: number }) {
  if (shortcut.iconKey === 'github') return <GitHubIcon width={size} height={size} className="text-ink-2" />
  if (shortcut.iconKey === 'brightspace')
    return <GradCapIcon width={size} height={size} className="text-[#e8542a]" />
  const letter = (shortcut.name.trim()[0] || '?').toUpperCase()
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-[5px] font-semibold text-white"
      style={{
        width: size,
        height: size,
        backgroundColor: colorFor(shortcut.url || shortcut.name),
        fontSize: Math.round(size * 0.55)
      }}
    >
      {letter}
    </span>
  )
}

function useShortcuts(): { shortcuts: Shortcut[]; setShortcuts: (s: Shortcut[]) => void } {
  const [shortcuts, setShortcuts] = useState<Shortcut[]>([])
  useEffect(() => {
    void window.donny.shortcuts.list().then(setShortcuts)
  }, [])
  return { shortcuts, setShortcuts }
}

function openShortcut(id: number): void {
  void window.donny.shortcuts.open(id).catch(() => {
    /* invalid/blocked URLs are rejected in the main process */
  })
}

export function QuickAccessSection() {
  const { shortcuts, setShortcuts } = useShortcuts()
  const [manage, setManage] = useState(false)

  return (
    <div className="mt-4">
      <div className="flex items-center justify-between px-1">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">
          Quick Access
        </h2>
        <button
          type="button"
          title="Manage shortcuts"
          onClick={() => setManage(true)}
          className="flex h-5 w-5 items-center justify-center rounded text-ink-3 transition-colors hover:bg-white/[0.06] hover:text-ink"
        >
          <GearIcon width={12} height={12} />
        </button>
      </div>
      <div className="mt-1 space-y-0.5">
        {shortcuts.length === 0 && (
          <p className="px-2.5 py-1 text-[11px] text-ink-3">No shortcuts yet</p>
        )}
        {shortcuts.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => openShortcut(s.id)}
            title={s.name}
            className="group flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium text-ink-3 transition-colors hover:bg-white/[0.04] hover:text-ink-2"
          >
            <ShortcutIcon shortcut={s} size={16} />
            <span className="truncate">{s.name}</span>
            <ExternalIcon
              width={11}
              height={11}
              className="ml-auto shrink-0 text-ink-3/70 transition-colors group-hover:text-ink-2"
            />
          </button>
        ))}
      </div>

      {manage && (
        <ShortcutsModal
          shortcuts={shortcuts}
          onChange={setShortcuts}
          onClose={() => setManage(false)}
        />
      )}
    </div>
  )
}

export function QuickAccessRow() {
  const { shortcuts } = useShortcuts()
  if (shortcuts.length === 0) return null
  return (
    <div className="hidden items-center gap-0.5 sm:flex">
      {shortcuts.map((s) => (
        <button
          key={s.id}
          type="button"
          title={s.name}
          onClick={() => openShortcut(s.id)}
          className="flex h-7 w-7 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-white/[0.06] hover:text-ink"
        >
          <ShortcutIcon shortcut={s} size={15} />
        </button>
      ))}
    </div>
  )
}

function ShortcutRow({
  shortcut,
  onSave,
  onDelete,
  onMove,
  canUp,
  canDown
}: {
  shortcut: Shortcut
  onSave: (id: number, name: string, url: string) => void
  onDelete: (id: number) => void
  onMove: (index: number, dir: -1 | 1) => void
  canUp: boolean
  canDown: boolean
}) {
  const [name, setName] = useState(shortcut.name)
  const [url, setUrl] = useState(shortcut.url)
  return (
    <div className="flex items-center gap-1.5">
      <ShortcutIcon shortcut={shortcut} size={16} />
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => onSave(shortcut.id, name, url)}
        placeholder="Name"
        className="h-7 w-24 rounded-lg border border-line bg-surface px-2 text-[12px] text-ink outline-none focus:border-line-strong"
      />
      <input
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        onBlur={() => onSave(shortcut.id, name, url)}
        placeholder={shortcut.iconKey === 'brightspace' ? 'Uses configured homepage' : 'https://…'}
        spellCheck={false}
        className="h-7 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 text-[11px] text-ink outline-none focus:border-line-strong"
      />
      <button
        type="button"
        title="Move up"
        disabled={!canUp}
        onClick={() => onMove(0, -1)}
        className="flex h-6 w-6 items-center justify-center rounded text-ink-3 hover:bg-white/[0.06] hover:text-ink disabled:opacity-30"
      >
        <ChevronUpIcon width={13} height={13} />
      </button>
      <button
        type="button"
        title="Move down"
        disabled={!canDown}
        onClick={() => onMove(0, 1)}
        className="flex h-6 w-6 items-center justify-center rounded text-ink-3 hover:bg-white/[0.06] hover:text-ink disabled:opacity-30"
      >
        <ChevronDownIcon width={13} height={13} />
      </button>
      <button
        type="button"
        title="Delete"
        onClick={() => onDelete(shortcut.id)}
        className="flex h-6 w-6 items-center justify-center rounded text-ink-3 hover:bg-[#f87171]/[0.12] hover:text-[#f87171]"
      >
        <TrashIcon width={12} height={12} />
      </button>
    </div>
  )
}

function ShortcutsModal({
  shortcuts,
  onChange,
  onClose
}: {
  shortcuts: Shortcut[]
  onChange: (s: Shortcut[]) => void
  onClose: () => void
}) {
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async (): Promise<void> => {
    onChange(await window.donny.shortcuts.list())
  }, [onChange])

  const add = useCallback(async () => {
    setError(null)
    try {
      await window.donny.shortcuts.create({ name, url })
      setName('')
      setUrl('')
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add shortcut')
    }
  }, [name, url, refresh])

  const save = useCallback(
    async (id: number, nextName: string, nextUrl: string) => {
      setError(null)
      try {
        await window.donny.shortcuts.update(id, { name: nextName, url: nextUrl })
        await refresh()
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Invalid URL')
      }
    },
    [refresh]
  )

  const remove = useCallback(
    async (id: number) => {
      onChange(await window.donny.shortcuts.remove(id))
    },
    [onChange]
  )

  const move = useCallback(
    async (index: number, dir: -1 | 1) => {
      const next = [...shortcuts]
      const j = index + dir
      if (j < 0 || j >= next.length) return
      const tmp = next[index]
      next[index] = next[j]
      next[j] = tmp
      onChange(await window.donny.shortcuts.reorder(next.map((s) => s.id)))
    },
    [shortcuts, onChange]
  )

  return (
    <Modal title="Manage shortcuts" onClose={onClose} width={480}>
      <div className="space-y-3">
        <div className="space-y-2">
          {shortcuts.map((s, index) => (
            <ShortcutRow
              key={s.id}
              shortcut={s}
              onSave={save}
              onDelete={remove}
              onMove={(i, dir) => void move(index + i, dir)}
              canUp={index > 0}
              canDown={index < shortcuts.length - 1}
            />
          ))}
        </div>

        <div className="flex items-center gap-2 border-t border-line pt-3">
          <PlusIcon width={14} height={14} className="text-ink-3" />
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name (e.g. Canvas)"
            className="h-8 w-28 rounded-lg border border-line bg-surface px-2.5 text-[12px] text-ink outline-none focus:border-line-strong"
          />
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void add()
            }}
            placeholder="https://…"
            spellCheck={false}
            className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 text-[12px] text-ink outline-none focus:border-line-strong"
          />
          <Button variant="primary" size="sm" onClick={() => void add()}>
            Add
          </Button>
        </div>

        {error && <p className="text-[11px] text-[#f87171]">{error}</p>}
        <p className="text-[10px] text-ink-3">
          Only public HTTPS URLs are allowed. Shortcuts open in your default browser.
        </p>
      </div>
    </Modal>
  )
}
