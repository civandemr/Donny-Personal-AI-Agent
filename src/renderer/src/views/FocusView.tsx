import { useState } from 'react'
import { useConversation } from '../conversation'
import { CORE_LABELS } from '../lib/coreState'
import type { WorkspacePage } from '../lib/navigation'
import { AppNav } from '../components/AppNav'
import { ConversationHistory } from '../components/ConversationHistory'
import { ConversationPane } from '../components/ConversationPane'
import { ContextPanel } from '../components/ContextPanel'
import { PanelLeftIcon, PanelRightIcon } from '../components/Icon'

interface FocusViewProps {
  /** Navigate to a Workspace page from the unified rail. */
  onOpenPage: (page: WorkspacePage) => void
}

/**
 * Donny's primary page — the full conversation. It shares one navigation, one
 * conversation and one approval session with Workspace via ConversationProvider.
 */
export function FocusView({ onOpenPage }: FocusViewProps) {
  const { activeConversation, coreState, proposals, newChat } = useConversation()
  const [historyOpen, setHistoryOpen] = useState(false)
  const [contextOpen, setContextOpen] = useState(false)
  const pendingApprovals = proposals.filter((p) => p.status === 'pending').length

  const startNewChat = (): void => {
    newChat()
    setHistoryOpen(false)
  }

  return (
    <div className={`donny-focus ${historyOpen ? 'is-history-open' : ''} ${contextOpen ? 'is-context-open' : ''}`}>
      <AppNav
        coreState={coreState}
        active="donny"
        onSelect={(target) => {
          if (target !== 'donny') onOpenPage(target)
        }}
        pendingApprovals={pendingApprovals}
        onNewChat={startNewChat}
      />

      <main className="donny-focus-main">
        <header className="donny-focus-header app-drag">
          <button
            type="button"
            className="donny-icon-button app-no-drag donny-history-toggle"
            aria-label={historyOpen ? 'Hide conversation history' : 'Show conversation history'}
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen((v) => !v)}
          >
            <PanelLeftIcon width={15} height={15} />
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-[13px] font-medium text-text-primary">
              {activeConversation?.title ?? 'New conversation'}
            </h1>
            <p className="truncate text-[11px] text-text-muted">{CORE_LABELS[coreState]}</p>
          </div>
          <div className="flex-1" />
          <button
            type="button"
            className="donny-icon-button app-no-drag"
            aria-label={contextOpen ? 'Hide context' : 'Show context'}
            aria-expanded={contextOpen}
            onClick={() => setContextOpen((v) => !v)}
          >
            <PanelRightIcon width={15} height={15} />
          </button>
        </header>

        <div className="donny-focus-body">
          <ConversationHistory coreState={coreState} onSelect={() => setHistoryOpen(false)} />
          <ConversationPane />
          {contextOpen && <div className="donny-context-scrim" onClick={() => setContextOpen(false)} />}
          <div className="donny-focus-context">
            <ContextPanel onClose={() => setContextOpen(false)} />
          </div>
        </div>
      </main>
    </div>
  )
}
