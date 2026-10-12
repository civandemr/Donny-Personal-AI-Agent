/**
 * DeepSeek API client (OpenAI-compatible).
 *
 * Pure module: uses the global fetch and an injected AbortSignal. No Electron
 * or filesystem access, so it is unit-testable with a mocked fetch.
 */

export const DEFAULT_MODEL = 'deepseek-flash'
export const DEFAULT_BASE_URL = 'https://api.deepseek.com'

export interface ToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export interface ChatCompletionMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | null
  tool_calls?: ToolCall[]
  tool_call_id?: string
}

export interface StreamUsage {
  promptTokens: number | null
  completionTokens: number | null
}

/** Missing/invalid provider metadata is unknown, never an invented zero. */
export function providerUsage(raw: unknown): StreamUsage {
  const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const count = (v: unknown): number | null => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null
  return { promptTokens: count(value.prompt_tokens), completionTokens: count(value.completion_tokens) }
}

export interface StreamResult {
  content: string
  toolCalls: ToolCall[]
  usage: StreamUsage
  finishReason: string | null
}

interface StreamOptions {
  apiKey: string
  model: string
  messages: ChatCompletionMessage[]
  tools?: unknown[]
  /** Force the isolated interpreter tool; ordinary chat retains auto tool selection. */
  toolChoice?: { type: 'function'; function: { name: string } }
  maxOutputTokens: number
  signal: AbortSignal
  onDelta?: (text: string) => void
  onUsage?: (usage: StreamUsage) => void
  baseUrl?: string
  fetchImpl?: typeof fetch
}

interface DeltaToolCall {
  index: number
  id?: string
  type?: 'function'
  function?: { name?: string; arguments?: string }
}

function assertOk(res: Response): void {
  if (res.ok) return
  let detail = ''
  // Never include request headers/body; only a short server message.
  if (res.status === 401) detail = 'Invalid API key'
  else if (res.status === 402) detail = 'Insufficient balance'
  else if (res.status === 429) detail = 'Rate limited'
  else if (res.status >= 500) detail = 'Provider temporarily unavailable'
  throw new Error(`DeepSeek request failed (HTTP ${res.status})${detail ? `: ${detail}` : ''}`)
}

export async function streamChatCompletion(opts: StreamOptions): Promise<StreamResult> {
  const doFetch = opts.fetchImpl ?? fetch
  const res = await doFetch(`${opts.baseUrl ?? DEFAULT_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${opts.apiKey}`
    },
    signal: opts.signal,
    body: JSON.stringify({
      model: opts.model,
      messages: opts.messages,
      stream: true,
      stream_options: { include_usage: true },
      max_tokens: opts.maxOutputTokens,
      ...(opts.tools && opts.tools.length ? { tools: opts.tools, tool_choice: opts.toolChoice ?? 'auto' } : {}),
      ...(opts.toolChoice ? { thinking: { type: 'disabled' } } : {})
    })
  })

  assertOk(res)
  if (!res.body) throw new Error('Empty response stream')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let content = ''
  const toolCalls = new Map<number, ToolCall>()
  const usage: StreamUsage = { promptTokens: null, completionTokens: null }
  let finishReason: string | null = null
  let sawDone = false
  let malformed = false

  const handleData = (payload: string): void => {
    if (!payload) return
    if (payload === '[DONE]') { sawDone = true; return }
    if (sawDone) malformed = true
    let json: {
      choices?: {
        delta?: { content?: string; tool_calls?: DeltaToolCall[] }
        finish_reason?: string | null
      }[]
      usage?: { prompt_tokens?: number; completion_tokens?: number } | null
    }
    try {
      json = JSON.parse(payload)
    } catch {
      malformed = true
      return
    }

    // Persist metadata immediately: a later read/abort/parse error must not
    // discard usage the provider has already reported.
    if (json?.usage) {
      const received = providerUsage(json.usage)
      usage.promptTokens = received.promptTokens ?? usage.promptTokens
      usage.completionTokens = received.completionTokens ?? usage.completionTokens
      opts.onUsage?.({ ...usage })
    }

    const choice = json?.choices?.[0]
    const delta = choice?.delta
    if (typeof delta?.content === 'string' && delta.content) {
      content += delta.content
      opts.onDelta?.(delta.content)
    }
    if (delta?.tool_calls) {
      if (!Array.isArray(delta.tool_calls)) { malformed = true; return }
      for (const tc of delta.tool_calls) {
        if (!tc || !Number.isSafeInteger(tc.index) || tc.index < 0 ||
            (tc.type !== undefined && tc.type !== 'function') ||
            (tc.id !== undefined && typeof tc.id !== 'string') ||
            (tc.function?.name !== undefined && typeof tc.function.name !== 'string') ||
            (tc.function?.arguments !== undefined && typeof tc.function.arguments !== 'string')) {
          malformed = true
          continue
        }
        const existing = toolCalls.get(tc.index) ?? {
          id: '',
          type: 'function' as const,
          function: { name: '', arguments: '' }
        }
        if (existing.id && tc.id && existing.id !== tc.id) malformed = true
        if (tc.id) existing.id = tc.id
        if (tc.function?.name) existing.function.name += tc.function.name
        if (tc.function?.arguments) existing.function.arguments += tc.function.arguments
        toolCalls.set(tc.index, existing)
      }
    }
    if (choice?.finish_reason) finishReason = choice.finish_reason
  }

  for (;;) {
    opts.signal.throwIfAborted()
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      const trimmed = line.trim()
      if (trimmed.startsWith('data:')) handleData(trimmed.slice(5).trim())
    }
  }
  if (buffer.trim().startsWith('data:')) handleData(buffer.trim().slice(5).trim())
  opts.signal.throwIfAborted()

  if (opts.toolChoice) {
    const calls = [...toolCalls.values()]
    if (!sawDone || finishReason !== 'tool_calls' || malformed || calls.length !== 1 || !toolCalls.has(0) ||
        !calls[0].id.trim() || calls[0].function.name !== opts.toolChoice.function.name) {
      throw new Error('Incomplete or invalid semantic response; no proposal was created')
    }
    try {
      const args: unknown = JSON.parse(calls[0].function.arguments)
      if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('invalid')
    } catch {
      throw new Error('Malformed semantic tool arguments; no proposal was created')
    }
  }

  return {
    content,
    toolCalls: [...toolCalls.values()].filter((t) => t.function.name),
    usage,
    finishReason
  }
}

export async function testConnection(opts: {
  apiKey: string
  model: string
  baseUrl?: string
  fetchImpl?: typeof fetch
  signal?: AbortSignal
  onUsage?: (usage: StreamUsage) => void
}): Promise<{ ok: boolean; message: string }> {
  const doFetch = opts.fetchImpl ?? fetch
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  const signal = opts.signal ?? controller.signal
  try {
    const res = await doFetch(`${opts.baseUrl ?? DEFAULT_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${opts.apiKey}`
      },
      signal,
      body: JSON.stringify({
        model: opts.model,
        messages: [{ role: 'user', content: 'ping' }],
        max_tokens: 1,
        stream: false
      })
    })
    if (res.ok) {
      const body = await res.json() as { usage?: unknown }
      opts.onUsage?.(providerUsage(body.usage))
      return { ok: true, message: 'Connection successful' }
    }
    if (res.status === 401) return { ok: false, message: 'Invalid API key' }
    if (res.status === 402) return { ok: false, message: 'Insufficient balance' }
    if (res.status === 429) return { ok: false, message: 'Rate limited — try again shortly' }
    return { ok: false, message: `Connection failed (HTTP ${res.status})` }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { ok: false, message: 'Connection timed out' }
    }
    return { ok: false, message: 'Network error' }
  } finally {
    clearTimeout(timer)
  }
}
