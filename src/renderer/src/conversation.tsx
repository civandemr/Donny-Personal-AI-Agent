import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode
} from 'react'
import type { AIConfigState, ApprovalProposal, Conversation } from '@shared/types'
import { coreStateFor, type DonnyCoreState } from './lib/coreState'
import { ChatEventGate } from './lib/chatEventGate'
import { createConversationStreams } from './lib/conversationStreams'
import { friendlyErrorMessage } from './lib/chatErrors'

export interface UiMessage {
  id: number | string
  role: 'user' | 'assistant'
  content: string
  createdAt: string
}

export interface ConversationValue {
  config: AIConfigState | null
  ready: boolean
  configHint: string
  conversations: Conversation[]
  activeId: number | null
  activeConversation: Conversation | null
  messages: UiMessage[]
  proposals: ApprovalProposal[]
  streaming: boolean
  streamText: string
  pendingTool: string | null
  error: string | null
  coreState: DonnyCoreState
  dismissError: () => void
  selectConversation: (id: number) => Promise<void>
  newConversation: () => Promise<void>
  newChat: () => void
  clearConversation: () => Promise<void>
  copyConversation: () => Promise<boolean>
  send: (text: string) => Promise<void>
  cancel: () => void
  updateProposal: (updated: ApprovalProposal) => void
  renameConversation: (id: number, title: string) => Promise<void>
  removeConversation: (id: number) => Promise<void>
}

const ConversationContext = createContext<ConversationValue | null>(null)

/**
 * One owner for conversation + approval state so Focus and Workspace present the
 * same session. All provider calls, streaming gates, and approval authority stay
 * in their existing main-process owners; this only lifts renderer state.
 *
 * Streaming state is scoped per conversation: the visible stream is derived from
 * the active conversation, so switching conversations, starting a new chat, or
 * clearing/deleting a conversation can never lock the composer or leak another
 * conversation's text/tool indicator into the current view.
 */
export function ConversationProvider({ children }: { children: ReactNode }): ReactNode {
  const [config, setConfig] = useState<AIConfigState | null>(null)
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [activeId, setActiveId] = useState<number | null>(null)
  const [messages, setMessages] = useState<UiMessage[]>([])
  const [proposals, setProposals] = useState<ApprovalProposal[]>([])
  const [error, setError] = useState<string | null>(null)

  const activeIdRef = useRef<number | null>(null)
  const streamEvents = useRef(new ChatEventGate())
  const [streams] = useState(() => createConversationStreams())
  const streamSnapshot = useSyncExternalStore(streams.subscribe, streams.getSnapshot, streams.getSnapshot)

  const activeStream = activeId != null ? streamSnapshot[activeId] : undefined
  const streaming = activeStream != null
  const streamText = activeStream?.text ?? ''
  const pendingTool = activeStream?.pendingTool ?? null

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
        // No conversation is created until the user sends one, so Mini startup
        // performs the same reads it always did and no write is introduced.
        setActiveId(null)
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
      const conversationId = event.conversationId
      const isActive = conversationId === activeIdRef.current
      if (event.type === 'started') {
        streams.started(conversationId, event.requestId)
      } else if (event.type === 'delta') {
        streams.delta(conversationId, event.requestId, event.text)
      } else if (event.type === 'tool') {
        streams.tool(conversationId, event.requestId, event.name)
      } else if (event.type === 'proposal') {
        if (isActive) {
          setProposals((prev) => {
            const updates = [event.proposal, ...(event.supersededProposal ? [event.supersededProposal] : [])]
            const others = prev.filter((p) => !updates.some(update => update.id === p.id))
            return [...others, ...updates].sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1))
          })
        }
      } else if (event.type === 'done') {
        streams.finish(conversationId)
        if (isActive) {
          setMessages((prev) => [
            ...prev,
            {
              id: event.messageId,
              role: 'assistant',
              content: event.content,
              createdAt: new Date().toISOString()
            }
          ])
          void loadConversations()
        }
      } else if (event.type === 'error') {
        const cleared = streams.finish(conversationId)
        if (isActive) {
          const partial = cleared?.text ?? ''
          if (partial.trim()) {
            setMessages((prev) => [
              ...prev,
              { id: `p${Date.now()}`, role: 'assistant', content: partial, createdAt: new Date().toISOString() }
            ])
          }
          if (event.reason !== 'cancelled') {
            setError(friendlyErrorMessage(event.message, event.reason))
          }
        }
      }
    })
  }, [streams, loadConversations])

  const send = useCallback(
    async (text: string): Promise<void> => {
      const value = text.trim()
      if (!value || streaming) return
      setError(null)
      let id = activeId
      if (!id) {
        const convo = await window.donny.ai.createConversation()
        setConversations((prev) => [convo, ...prev])
        setActiveId(convo.id)
        id = convo.id
      }
      setMessages((prev) => [
        ...prev,
        { id: `u${Date.now()}`, role: 'user', content: value, createdAt: new Date().toISOString() }
      ])
      try {
        await window.donny.ai.send(id, value)
      } catch (err) {
        setError(friendlyErrorMessage(err instanceof Error ? err.message : 'Failed to send'))
      }
    },
    [streaming, activeId]
  )

  const cancel = useCallback((): void => {
    if (activeId != null) window.donny.ai.cancel(activeId)
  }, [activeId])

  const newConversation = useCallback(async (): Promise<void> => {
    const convo = await window.donny.ai.createConversation()
    setConversations((prev) => [convo, ...prev])
    setActiveId(convo.id)
    setMessages([])
    setProposals([])
    setError(null)
  }, [])

  // Start a fresh conversation without writing an empty row: the draft stays
  // local until the first message, which reuses the lazy creation in send().
  const newChat = useCallback((): void => {
    if (activeId != null && activeStream != null) {
      window.donny.ai.cancel(activeId)
      streams.drop(activeId)
    }
    setActiveId(null)
    setMessages([])
    setProposals([])
    setError(null)
  }, [activeId, activeStream, streams])

  const clearConversation = useCallback(async (): Promise<void> => {
    if (!activeId) return
    const id = activeId
    await window.donny.ai.clearConversation(id)
    streams.drop(id)
    setMessages([])
    setProposals([])
    setError(null)
  }, [activeId, streams])

  const copyConversation = useCallback(async (): Promise<boolean> => {
    if (messages.length === 0) return false
    const text = messages
      .map((m) => `${m.role === 'user' ? 'You' : 'Donny'}: ${m.content}`)
      .join('\n\n')
    await window.donny.clipboard.writeText(text)
    return true
  }, [messages])

  const renameConversation = useCallback(async (id: number, title: string): Promise<void> => {
    const list = await window.donny.ai.renameConversation(id, title)
    setConversations(list)
  }, [])

  const removeConversation = useCallback(
    async (id: number): Promise<void> => {
      const list = await window.donny.ai.deleteConversation(id)
      streams.drop(id)
      setConversations(list)
      if (id === activeId) {
        if (list.length > 0) await selectConversation(list[0].id)
        else await newConversation()
      }
    },
    [activeId, selectConversation, newConversation, streams]
  )

  const updateProposal = useCallback((updated: ApprovalProposal): void => {
    setProposals((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
  }, [])

  // Presentation state derives from the existing active conversation only.
  const [coreState, setCoreState] = useState<DonnyCoreState>('idle')
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const publish = (): void => {
      const now = Date.now()
      setCoreState(coreStateFor({ streaming, proposals }, now))
      const expiries = proposals
        .filter((p) => p.status === 'pending')
        .map((p) => Date.parse(p.expiresAt))
        .filter((at) => at > now)
      if (expiries.length) {
        timer = setTimeout(publish, Math.min(Math.min(...expiries) - now + 1, 2_147_483_647))
      }
    }
    publish()
    return () => {
      if (timer) clearTimeout(timer)
    }
  }, [streaming, proposals])

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeId) ?? null,
    [conversations, activeId]
  )

  const ready = !!config?.configured && !!config.enabled && !!config.consent
  const configHint = !config
    ? ''
    : !config.configured
      ? 'Add your DeepSeek API key in Settings → AI Provider.'
      : !config.enabled
        ? 'Enable AI in Settings → AI Provider.'
        : !config.consent
          ? 'Give consent in Settings → AI Provider to allow sending relevant task data.'
          : ''

  const value = useMemo<ConversationValue>(
    () => ({
      config,
      ready,
      configHint,
      conversations,
      activeId,
      activeConversation,
      messages,
      proposals,
      streaming,
      streamText,
      pendingTool,
      error,
      coreState,
      dismissError: () => setError(null),
      selectConversation,
      newConversation,
      newChat,
      clearConversation,
      copyConversation,
      send,
      cancel,
      updateProposal,
      renameConversation,
      removeConversation
    }),
    [
      config,
      ready,
      configHint,
      conversations,
      activeId,
      activeConversation,
      messages,
      proposals,
      streaming,
      streamText,
      pendingTool,
      error,
      coreState,
      selectConversation,
      newConversation,
      newChat,
      clearConversation,
      copyConversation,
      send,
      cancel,
      updateProposal,
      renameConversation,
      removeConversation
    ]
  )

  return <ConversationContext.Provider value={value}>{children}</ConversationContext.Provider>
}

export function useConversation(): ConversationValue {
  const ctx = useContext(ConversationContext)
  if (!ctx) throw new Error('useConversation must be used within ConversationProvider')
  return ctx
}
