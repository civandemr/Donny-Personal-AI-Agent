import { useState } from 'react'
import { useConversation } from '../conversation'
import { CORE_LABELS, type DonnyCoreState } from '../lib/coreState'
import { DonnyCore } from './DonnyCore'
import { PencilIcon, PlusIcon, TrashIcon } from './Icon'

interface ConversationHistoryProps {
  coreState: DonnyCoreState
  onSelect?: () => void
}

/** Shared conversation history. Selection/rename/delete reuse the existing AI IPC. */
export function ConversationHistory({ coreState, onSelect }: ConversationHistoryProps) {
  const {
    conversations,
    activeId,
    activeConversation,
    selectConversation,
    newConversation,
    renameConversation,
    removeConversation
  } = useConversation()
  const [renaming, setRenaming] = useState<number | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null)

  const commitRename = async (): Promise<void> => {
    if (renaming == null) return
    await renameConversation(renaming, renameValue)
    setRenaming(null)
  }

  const groups = groupByDay(conversations)

  return (
    <div className="donny-history flex min-h-0 flex-col">
      <div className="donny-history-identity">
        <DonnyCore size={34} state={coreState} />
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-text-primary">{activeConversation?.title ?? 'Donny'}</p>
          <p className="truncate text-[11px] text-text-muted">{CORE_LABELS[coreState]}</p>
        </div>
      </div>

      <button type="button" className="donny-new-chat" onClick={() => void newConversation()}>
        <PlusIcon width={14} height={14} />
        New conversation
      </button>

      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {groups.map((group) => (
          <div key={group.label}>
            <p className="donny-history-section">{group.label}</p>
            {group.items.map((c) => (
              <div
                key={c.id}
                className={`group donny-history-item ${c.id === activeId ? 'is-current' : ''}`}
              >
                {renaming === c.id ? (
                  <input
                    autoFocus
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onBlur={() => void commitRename()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void commitRename()
                      if (e.key === 'Escape') setRenaming(null)
                    }}
                    className="min-w-0 flex-1 rounded border border-border bg-panel px-1.5 py-0.5 text-caption text-text-primary outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      void selectConversation(c.id)
                      onSelect?.()
                    }}
                    className="min-w-0 flex-1 truncate text-left"
                    title={c.title}
                  >
                    {c.title}
                  </button>
                )}
                {renaming !== c.id &&
                  (confirmDelete === c.id ? (
                    <button
                      type="button"
                      onClick={() => void removeConversation(c.id)}
                      className="shrink-0 text-[10px] font-medium text-danger"
                    >
                      Delete
                    </button>
                  ) : (
                    <span className="donny-history-actions">
                      <button
                        type="button"
                        title="Rename"
                        onClick={() => {
                          setRenaming(c.id)
                          setRenameValue(c.title)
                        }}
                        className="rounded p-0.5 hover:bg-interaction-hover"
                      >
                        <PencilIcon width={11} height={11} />
                      </button>
                      <button
                        type="button"
                        title="Delete"
                        onClick={() => setConfirmDelete(c.id)}
                        className="rounded p-0.5 hover:bg-interaction-hover hover:text-danger"
                      >
                        <TrashIcon width={11} height={11} />
                      </button>
                    </span>
                  ))}
              </div>
            ))}
          </div>
        ))}
        {conversations.length === 0 && (
          <p className="px-2.5 py-2 text-[11px] text-text-muted">No conversations yet</p>
        )}
      </div>
    </div>
  )
}

function groupByDay(conversations: { id: number; title: string; updatedAt: string }[]): {
  label: string
  items: { id: number; title: string; updatedAt: string }[]
}[] {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  const groups = new Map<string, typeof conversations>()
  for (const c of conversations) {
    const at = new Date(c.updatedAt)
    at.setHours(0, 0, 0, 0)
    const label = at >= today ? 'Today' : at >= yesterday ? 'Yesterday' : 'Earlier'
    const list = groups.get(label) ?? []
    list.push(c)
    groups.set(label, list)
  }
  return ['Today', 'Yesterday', 'Earlier']
    .filter((label) => (groups.get(label)?.length ?? 0) > 0)
    .map((label) => ({ label, items: groups.get(label)! }))
}
