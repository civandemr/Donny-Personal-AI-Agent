import { coreStateFor, type DonnyCoreState } from '../lib/coreState'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AIConfigState, ApprovalProposal, Conversation } from '@shared/types'
import { ApprovalCard } from './ApprovalCard'
import { Markdown } from './Markdown'
import { ChatEventGate } from '../lib/chatEventGate'
import { friendlyErrorMessage, toolActivityLabel } from '../lib/chatErrors'
import { copyText } from '../lib/copy'
import { Button } from './ui'
import {
  ArrowLeftIcon,
  ChatIcon,
  CheckIcon,
  CopyIcon,
  SendIcon,
  SparkleIcon,
  PlusIcon,
  TrashIcon,
  PencilIcon,
  XIcon
} from './Icon'

interface ChatViewProps {
  onClose: () => void
  onCoreStateChange?: (state: DonnyCoreState) => void
}

function formatClock(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}

interface UiMessage {
  id: number | string
  role: 'user' | 'assistant'
  content: string
  createdAt: string
}

export function ChatView({ onClose, onCoreStateChange }: ChatViewProps) {
  const [config, setConfig] = useState<AIConfigState | null>(null)
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [activeId, setActiveId] = useState<number | null>(null)
  const [messages, setMessages] = useState<UiMessage[]>([])
  const [proposals, setProposals] = useState<ApprovalProposal[]>([])
  const [input, setInput] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [streamText, setStreamText] = useState('')
  const [pendingTool, setPendingTool] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null)
  const [renaming, setRenaming] = useState<number | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [copied, setCopied] = useState(false)
  const [copiedId, setCopiedId] = useState<UiMessage['id'] | null>(null)

  const activeIdRef = useRef<number | null>(null)
  const streamEvents = useRef(new ChatEventGate())
  const bottomRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)

  // Publish presentation state from the existing active conversation only.
  // No extra stream listener, provider call, or approval action is introduced.
  useEffect(() => {
    if (!onCoreStateChange) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const publish = () => {
      const now = Date.now()
      onCoreStateChange(coreStateFor({ streaming, proposals }, now))
      const expiries = proposals.filter((p) => p.status === 'pending')
        .map((p) => Date.parse(p.expiresAt)).filter((at) => at > now)
      if (expiries.length) timer = setTimeout(publish, Math.min(Math.min(...expiries) - now + 1, 2_147_483_647))
    }
    publish()
    return () => { if (timer) clearTimeout(timer) }
  }, [streaming, proposals, onCoreStateChange])

  const ready = !!config?.configured && !!config.enabled && !!config.consent
  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeId) ?? null,
    [conversations, activeId]
  )

  const timeline = useMemo(() => {
    const items = [
      ...messages.map((m) => ({ kind: 'message' as const, at: m.createdAt, message: m })),
      ...proposals.map((p) => ({ kind: 'proposal' as const, at: p.createdAt, proposal: p }))
    ]
    return items.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  }, [messages, proposals])

  const updateProposal = useCallback((updated: ApprovalProposal) => {
    setProposals((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
  }, [])

  useEffect(() => {
    activeIdRef.current = activeId
  }, [activeId])

  const loadConversations = useCallback(async (): Promise<Conversation[]> => {
    const list = await window.donny.ai.listConversations()
    setConversations(list)
    return list
  }, [])

  const selectConversation = useCallback(async (id: number): Promise<void> => {
    setActiveId(id)
    setError(null)
    setStreamText('')
    const [msgs, proposalList] = await Promise.all([
      window.donny.ai.getConversation(id),
      window.donny.ai.listProposals(id)
    ])
    setMessages(msgs)
    setProposals(proposalList)
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const [cfg, list] = await Promise.all([
        window.donny.ai.getConfig(),
        window.donny.ai.listConversations()
      ])
      if (cancelled) return
      setConfig(cfg)
      setConversations(list)
      if (list.length > 0) {
        void selectConversation(list[0].id)
      } else {
        const convo = await window.donny.ai.createConversation()
        if (cancelled) return
        setConversations([convo])
        setActiveId(convo.id)
        setMessages([])
        setProposals([])
      }
    })()
    return () => {
      cancelled = true
    }
  }, [selectConversation])

  useEffect(() => {
    return window.donny.ai.onStream((event) => {
      if (!streamEvents.current.accept(event)) return
      if (event.conversationId !== activeIdRef.current) return
      if (event.type === 'started') {
        setStreaming(true)
        setStreamText('')
        setPendingTool(null)
      } else if (event.type === 'delta') {
        setPendingTool(null)
        setStreamText((prev) => prev + event.text)
      } else if (event.type === 'tool') {
        setPendingTool(event.name)
      } else if (event.type === 'proposal') {
        setPendingTool(null)
        setProposals((prev) => {
          const others = prev.filter((p) => p.id !== event.proposal.id)
          return [...others, event.proposal].sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))
        })
      } else if (event.type === 'done') {
        setMessages((prev) => [
          ...prev,
          {
            id: event.messageId,
            role: 'assistant',
            content: event.content,
            createdAt: new Date().toISOString()
          }
        ])
        setStreamText('')
        setPendingTool(null)
        setStreaming(false)
        void loadConversations()
      } else if (event.type === 'error') {
        setStreamText((prev) => {
          if (prev.trim()) {
            setMessages((m) => [
              ...m,
              { id: `p${Date.now()}`, role: 'assistant', content: prev, createdAt: new Date().toISOString() }
            ])
          }
          return ''
        })
        setPendingTool(null)
        setStreaming(false)
        // User-initiated stops are not errors; never leave an infinite loader.
        if (event.reason !== 'cancelled') {
          setError(friendlyErrorMessage(event.message, event.reason))
        }
      }
    })
  }, [loadConversations])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, streamText, pendingTool])

  const send = useCallback(async () => {
    const text = input.trim()
    if (!text || streaming || !activeId) return
    setInput('')
    setError(null)
    setMessages((prev) => [
      ...prev,
      { id: `u${Date.now()}`, role: 'user', content: text, createdAt: new Date().toISOString() }
    ])
    setStreaming(true)
    setStreamText('')
    try {
      await window.donny.ai.send(activeId, text)
    } catch (err) {
      setStreaming(false)
      setError(friendlyErrorMessage(err instanceof Error ? err.message : 'Failed to send'))
    }
  }, [input, streaming, activeId])

  const cancel = useCallback(() => {
    if (activeId) window.donny.ai.cancel(activeId)
    setStreaming(false)
  }, [activeId])

  const newConversation = useCallback(async () => {
    const convo = await window.donny.ai.createConversation()
    setConversations((prev) => [convo, ...prev])
    setActiveId(convo.id)
    setMessages([])
    setProposals([])
    setStreamText('')
    setError(null)
    inputRef.current?.focus()
  }, [])

  const clearConversation = useCallback(async () => {
    if (!activeId) return
    await window.donny.ai.clearConversation(activeId)
    setMessages([])
    setProposals([])
    setError(null)
  }, [activeId])

  const copyConversation = useCallback(async () => {
    if (messages.length === 0) return
    const text = messages
      .map((m) => `${m.role === 'user' ? 'You' : 'Donny'}: ${m.content}`)
      .join('\n\n')
    await window.donny.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }, [messages])

  const copyMessage = useCallback(async (id: UiMessage['id'], content: string): Promise<void> => {
    if (!(await copyText(content))) return
    setCopiedId(id)
    setTimeout(() => setCopiedId((current) => (current === id ? null : current)), 1500)
  }, [])

  const removeConversation = useCallback(
    async (id: number) => {
      const list = await window.donny.ai.deleteConversation(id)
      setConversations(list)
      setConfirmDelete(null)
      if (id === activeId) {
        if (list.length > 0) void selectConversation(list[0].id)
        else void newConversation()
      }
    },
    [activeId, selectConversation, newConversation]
  )

  const commitRename = useCallback(async () => {
    if (renaming == null) return
    const list = await window.donny.ai.renameConversation(renaming, renameValue)
    setConversations(list)
    setRenaming(null)
  }, [renaming, renameValue])

  const configHint = !config
    ? ''
    : !config.configured
      ? 'Add your DeepSeek API key in Settings → AI Provider.'
      : !config.enabled
        ? 'Enable AI in Settings → AI Provider.'
        : !config.consent
          ? 'Give consent in Settings → AI Provider to allow sending relevant task data.'
          : ''

  return (
    <div className="flex h-full overflow-hidden">
      <aside className="hidden w-48 shrink-0 flex-col border-r border-line p-2 md:flex">
        <Button variant="subtle" size="sm" onClick={() => void newConversation()} className="mb-2">
          <PlusIcon width={13} height={13} />
          New chat
        </Button>
        <div className="flex-1 space-y-0.5 overflow-y-auto">
          {conversations.map((c) => (
            <div
              key={c.id}
              className={`group flex items-center gap-1 rounded-lg px-2 py-1.5 text-[12px] transition-colors ${
                c.id === activeId ? 'bg-white/[0.08] text-ink' : 'text-ink-3 hover:bg-white/[0.04]'
              }`}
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
                  className="min-w-0 flex-1 rounded border border-line bg-surface px-1.5 py-0.5 text-[12px] text-ink outline-none"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => void selectConversation(c.id)}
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
                    className="shrink-0 text-[10px] font-medium text-[#f87171]"
                  >
                    Delete
                  </button>
                ) : (
                  <span className="flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100">
                    <button
                      type="button"
                      title="Rename"
                      onClick={() => {
                        setRenaming(c.id)
                        setRenameValue(c.title)
                      }}
                      className="rounded p-0.5 hover:bg-white/[0.08]"
                    >
                      <PencilIcon width={11} height={11} />
                    </button>
                    <button
                      type="button"
                      title="Delete"
                      onClick={() => setConfirmDelete(c.id)}
                      className="rounded p-0.5 hover:bg-white/[0.08] hover:text-[#f87171]"
                    >
                      <TrashIcon width={11} height={11} />
                    </button>
                  </span>
                ))}
            </div>
          ))}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-3">
          <button
            type="button"
            onClick={onClose}
            title="Back"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-white/[0.06] hover:text-ink"
          >
            <ArrowLeftIcon width={15} height={15} />
          </button>
          <ChatIcon width={15} height={15} className="text-accent" />
          <span className="truncate text-[13px] font-medium text-ink">
            {activeConversation?.title ?? 'Chat'}
          </span>
          <select
            value={activeId ?? ''}
            onChange={(e) => void selectConversation(Number(e.target.value))}
            className="ml-2 h-7 max-w-[8rem] rounded-lg border border-line bg-surface px-1.5 text-[11px] text-ink-2 outline-none md:hidden"
          >
            {conversations.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <div className="flex-1" />
          <button
            type="button"
            onClick={() => void newConversation()}
            title="New conversation"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-white/[0.06] hover:text-ink"
          >
            <PlusIcon width={15} height={15} />
          </button>
          <button
            type="button"
            onClick={() => void copyConversation()}
            disabled={messages.length === 0}
            title="Copy conversation"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-white/[0.06] hover:text-ink disabled:opacity-40"
          >
            {copied ? <CheckIcon width={14} height={14} className="text-accent" /> : <CopyIcon width={14} height={14} />}
          </button>
          <button
            type="button"
            onClick={() => void clearConversation()}
            title="Clear conversation"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-ink-3 transition-colors hover:bg-white/[0.06] hover:text-ink"
          >
            <TrashIcon width={14} height={14} />
          </button>
        </header>

        <div className="flex-1 select-text overflow-y-auto px-4 py-4">
          {!ready && (
            <div className="mx-auto mb-4 max-w-md rounded-xl border border-line bg-surface p-3 text-center">
              <SparkleIcon width={18} height={18} className="mx-auto text-accent" />
              <p className="mt-1 text-[12px] text-ink-2">AI Chat is not enabled yet</p>
              <p className="mt-0.5 text-[11px] text-ink-3">{configHint}</p>
            </div>
          )}

          {messages.length === 0 && proposals.length === 0 && ready && (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
              <SparkleIcon width={22} height={22} className="text-accent" />
              <p className="text-[13px] font-medium text-ink">Ask Donny about your work</p>
              <p className="max-w-xs text-[11px] text-ink-3">
                Try “What’s due this week?”, “Show my CS 436 assignments”, or “What’s my next
                deadline?”
              </p>
            </div>
          )}

          <div className="mx-auto flex max-w-2xl flex-col gap-3">
            {timeline.map((item) =>
              item.kind === 'message' ? (
                <div
                  key={item.message.id}
                  className={`group flex flex-col ${item.message.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  {item.message.role === 'user' ? (
                    <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl bg-accent px-3.5 py-2 text-[13px] leading-relaxed text-white">
                      {item.message.content}
                    </div>
                  ) : (
                    <div className="max-w-[85%] rounded-2xl border border-line bg-surface px-3.5 py-2 text-[13px] leading-relaxed text-ink">
                      <Markdown content={item.message.content} />
                    </div>
                  )}
                  <div className="mt-1 flex items-center gap-1.5 px-1">
                    <span className="text-[10px] text-ink-3">
                      {formatClock(item.message.createdAt)}
                    </span>
                    {item.message.role === 'assistant' && (
                      <button
                        type="button"
                        onClick={() => void copyMessage(item.message.id, item.message.content)}
                        title="Copy message"
                        className="flex items-center gap-1 text-[10px] text-ink-3 opacity-0 transition-opacity hover:text-ink group-hover:opacity-100"
                      >
                        {copiedId === item.message.id ? (
                          <CheckIcon width={11} height={11} className="text-accent" />
                        ) : (
                          <CopyIcon width={11} height={11} />
                        )}
                        {copiedId === item.message.id ? 'Copied' : 'Copy'}
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div key={item.proposal.id} className="flex flex-col items-start">
                  <ApprovalCard proposal={item.proposal} onChanged={updateProposal} />
                </div>
              )
            )}

            {streaming && (
              <div className="flex flex-col items-start">
                <div className="max-w-[85%] rounded-2xl border border-line bg-surface px-3.5 py-2 text-[13px] leading-relaxed text-ink">
                  {streamText ? (
                    <Markdown content={streamText} />
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-ink-3">
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-3 [animation-delay:-0.2s]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-3 [animation-delay:-0.1s]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-3" />
                    </span>
                  )}
                </div>
                {pendingTool && !streamText && (
                  <span className="mt-1 px-1 text-[10px] text-ink-3">
                    Looking up {toolActivityLabel(pendingTool)}…
                  </span>
                )}
              </div>
            )}
          </div>
          <div ref={bottomRef} />
        </div>

        {error && (
          <div className="mx-4 mb-2 flex items-center justify-between gap-2 rounded-lg bg-[#f87171]/[0.12] px-3 py-2 text-[11px] text-[#f87171]">
            <span className="truncate">{error}</span>
            <button type="button" onClick={() => setError(null)} className="shrink-0">
              <XIcon width={12} height={12} />
            </button>
          </div>
        )}

        <div className="border-t border-line p-3">
          <div className="mx-auto flex max-w-2xl items-end gap-2">
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  void send()
                }
              }}
              disabled={!ready || streaming}
              rows={1}
              placeholder={ready ? 'Ask Donny…' : 'Enable AI in Settings to chat'}
              className="max-h-32 min-h-[38px] flex-1 resize-none rounded-xl border border-line bg-surface px-3 py-2 text-[13px] text-ink outline-none placeholder:text-ink-3 focus:border-line-strong disabled:opacity-50"
            />
            {streaming ? (
              <Button variant="subtle" size="md" onClick={cancel}>
                Stop
              </Button>
            ) : (
              <Button
                variant="primary"
                size="md"
                onClick={() => void send()}
                disabled={!ready || !input.trim()}
              >
                <SendIcon width={14} height={14} />
              </Button>
            )}
          </div>
          <p className="mx-auto mt-1.5 max-w-2xl text-[10px] text-ink-3">
            Relevant task and course data may be sent to DeepSeek to answer your question.
          </p>
        </div>
      </div>
    </div>
  )
}
