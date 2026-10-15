import { useEffect, useMemo, useRef, useState } from 'react'
import type { ApprovalProposal } from '@shared/types'
import { useStore } from '../store'
import { useConversation, type UiMessage } from '../conversation'
import { Markdown } from './Markdown'
import { ApprovalCard } from './ApprovalCard'
import { DonnyCore } from './DonnyCore'
import { copyText } from '../lib/copy'
import { toolActivityLabel } from '../lib/chatErrors'
import { Button } from './ui'
import { CheckIcon, CopyIcon, SendIcon, SparkleIcon, XIcon } from './Icon'

function formatClock(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}

// Grounded in the capabilities Donny supports today; no generic filler prompts.
const EMPTY_SUGGESTIONS = ['Plan my day', 'Review my tasks', 'Create a Space']

interface ConversationPaneProps {
  /** Compact spacing for embedded/rail usage. */
  compact?: boolean
  /** In the narrow assistant panel, approvals are routed to the full conversation. */
  hideProposals?: boolean
}

/** Shared conversation surface. Approval authority stays in the Approval Card. */
export function ConversationPane({ compact = false, hideProposals = false }: ConversationPaneProps) {
  const {
    ready,
    configHint,
    activeId,
    messages,
    proposals,
    streaming,
    streamText,
    pendingTool,
    coreState,
    error,
    dismissError,
    send,
    cancel,
    updateProposal
  } = useConversation()
  const { refresh } = useStore()

  const [input, setInput] = useState('')
  const [copiedId, setCopiedId] = useState<UiMessage['id'] | null>(null)
  const bottomRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    setInput('')
    inputRef.current?.focus()
  }, [activeId])

  const timeline = useMemo(() => {
    const items = [
      ...messages.map((m) => ({ kind: 'message' as const, at: m.createdAt, message: m })),
      ...(hideProposals ? [] : proposals.map((p) => ({ kind: 'proposal' as const, at: p.createdAt, proposal: p })))
    ]
    return items.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  }, [messages, proposals, hideProposals])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, streamText, pendingTool])

  const onProposalChanged = (updated: ApprovalProposal): void => {
    updateProposal(updated)
    if (updated.status === 'approved' || updated.status === 'rejected') void refresh()
  }

  const submit = (): void => {
    const text = input
    if (!text.trim() || streaming) return
    setInput('')
    void send(text)
  }

  const copyMessage = async (id: UiMessage['id'], content: string): Promise<void> => {
    if (!(await copyText(content))) return
    setCopiedId(id)
    setTimeout(() => setCopiedId((current) => (current === id ? null : current)), 1500)
  }

  return (
    <div className={`flex min-h-0 min-w-0 flex-1 flex-col ${compact ? 'donny-conversation-compact' : ''}`}>
      <div className={`flex-1 select-text overflow-y-auto ${compact ? 'px-3 py-3' : 'px-5 py-6'}`}>
        {!ready && (
          <div className="mx-auto mb-4 max-w-md rounded-2xl border border-border bg-panel/70 p-3.5 text-center">
            <SparkleIcon width={18} height={18} className="mx-auto text-accent" />
            <p className="mt-1.5 text-label text-text-secondary">AI Chat is not enabled yet</p>
            <p className="mt-0.5 text-caption text-text-muted">{configHint}</p>
          </div>
        )}

        {timeline.length === 0 && ready && (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <DonnyCore size={compact ? 44 : 96} state={coreState} />
            <p className="text-body font-medium text-text-primary">What can I help you with?</p>
            <div className="donny-empty-suggestions">
              {EMPTY_SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  className="donny-empty-suggestion"
                  onClick={() => void send(suggestion)}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className={`mx-auto flex flex-col gap-6 ${compact ? 'max-w-none' : 'max-w-2xl'}`}>
          {timeline.map((item) =>
            item.kind === 'message' ? (
              item.message.role === 'user' ? (
                <div key={item.message.id} className="flex flex-col items-end">
                  <div className="donny-user-bubble max-w-[82%] whitespace-pre-wrap px-3.5 py-2 text-body leading-relaxed">
                    {item.message.content}
                  </div>
                  <span className="mt-1 px-1 text-[10px] text-text-muted">
                    {formatClock(item.message.createdAt)}
                  </span>
                </div>
              ) : (
                <article key={item.message.id} className="donny-assistant group" aria-label="Donny">
                  <div className="donny-assistant-avatar">
                    <DonnyCore size={20} state="idle" />
                  </div>
                  <div className="donny-assistant-content">
                    <div className="donny-assistant-head">
                      <span className="donny-assistant-name">Donny</span>
                      <span className="donny-assistant-time">{formatClock(item.message.createdAt)}</span>
                      <button
                        type="button"
                        onClick={() => void copyMessage(item.message.id, item.message.content)}
                        title="Copy message"
                        aria-label="Copy message"
                        className="donny-assistant-copy"
                      >
                        {copiedId === item.message.id ? (
                          <CheckIcon width={12} height={12} className="text-accent" />
                        ) : (
                          <CopyIcon width={12} height={12} />
                        )}
                        <span>{copiedId === item.message.id ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <div className="donny-message-body">
                      <Markdown content={item.message.content} />
                    </div>
                  </div>
                </article>
              )
            ) : (
              <article key={item.proposal.id} className="donny-assistant group" aria-label="Donny action">
                <div className="donny-assistant-avatar">
                  <DonnyCore size={20} state="awaiting-approval" />
                </div>
                <div className="donny-assistant-content">
                  <div className="donny-assistant-head">
                    <span className="donny-assistant-name">Donny</span>
                    <span className="donny-assistant-time">Action needed</span>
                  </div>
                  <div className="donny-approval-integration">
                    <ApprovalCard proposal={item.proposal} onChanged={onProposalChanged} />
                  </div>
                </div>
              </article>
            )
          )}

          {streaming && (
            <article className="donny-assistant donny-streaming group" aria-live="polite" aria-label="Donny responding">
              <div className="donny-assistant-avatar">
                <DonnyCore size={20} state={streamText ? 'idle' : coreState} />
              </div>
              <div className="donny-assistant-content">
                <div className="donny-assistant-head">
                  <span className="donny-assistant-name">Donny</span>
                  {!streamText && (
                    <span className="donny-thinking-status" role="status">
                      {pendingTool ? `Looking up ${toolActivityLabel(pendingTool)}…` : 'Thinking'}
                    </span>
                  )}
                </div>
                {streamText && (
                  <div className="donny-message-body donny-stream-in">
                    <Markdown content={streamText} />
                  </div>
                )}
              </div>
            </article>
          )}
        </div>
        <div ref={bottomRef} />
      </div>

      {error && (
        <div className="mx-4 mb-2 flex items-center justify-between gap-2 rounded-xl bg-danger/[0.12] px-3 py-2 text-caption text-danger">
          <span className="truncate">{error}</span>
          <button type="button" onClick={dismissError} className="shrink-0">
            <XIcon width={12} height={12} />
          </button>
        </div>
      )}

      <div className={`shrink-0 ${compact ? 'p-2.5' : 'px-4 py-3'}`}>
        <div className={`donny-composer mx-auto flex items-end gap-2 rounded-2xl p-2 ${compact ? '' : 'max-w-2xl'}`}>
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                submit()
              }
            }}
            disabled={!ready || streaming}
            rows={1}
            placeholder={ready ? 'Ask Donny, or think out loud…' : 'Enable AI in Settings to chat'}
            className="max-h-32 min-h-[34px] flex-1 resize-none bg-transparent px-1.5 py-1 text-body text-text-primary outline-none placeholder:text-text-muted disabled:opacity-50"
          />
          {streaming ? (
            <Button variant="subtle" size="md" onClick={cancel}>
              Stop
            </Button>
          ) : (
            <button
              type="button"
              onClick={submit}
              disabled={!ready || !input.trim()}
              aria-label="Send message"
              className="donny-send flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-text-primary disabled:opacity-40"
            >
              <SendIcon width={15} height={15} />
            </button>
          )}
        </div>
        {!compact && (
          <p className="mx-auto mt-1.5 max-w-2xl text-[10px] text-text-muted">
            Relevant task and space data may be sent to DeepSeek to answer your question.
          </p>
        )}
      </div>
    </div>
  )
}
