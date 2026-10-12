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
  promptTokens: number
  completionTokens: number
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
  maxOutputTokens: number
  signal: AbortSignal
  onDelta?: (text: string) => void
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
      ...(opts.tools && opts.tools.length ? { tools: opts.tools, tool_choice: 'auto' } : {})
    })
  })

  assertOk(res)
  if (!res.body) throw new Error('Empty response stream')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let content = ''
  const toolCalls = new Map<number, ToolCall>()
  const usage: StreamUsage = { promptTokens: 0, completionTokens: 0 }
  let finishReason: string | null = null

  const handleData = (payload: string): void => {
    if (!payload || payload === '[DONE]') return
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
      return
    }

    const choice = json.choices?.[0]
    const delta = choice?.delta
    if (delta?.content) {
      content += delta.content
      opts.onDelta?.(delta.content)
    }
    if (delta?.tool_calls) {
      for (const tc of delta.tool_calls) {
        const existing = toolCalls.get(tc.index) ?? {
          id: '',
          type: 'function' as const,
          function: { name: '', arguments: '' }
        }
        if (tc.id) existing.id = tc.id
        if (tc.function?.name) existing.function.name += tc.function.name
        if (tc.function?.arguments) existing.function.arguments += tc.function.arguments
        toolCalls.set(tc.index, existing)
      }
    }
    if (choice?.finish_reason) finishReason = choice.finish_reason
    if (json.usage) {
      usage.promptTokens = json.usage.prompt_tokens ?? usage.promptTokens
      usage.completionTokens = json.usage.completion_tokens ?? usage.completionTokens
    }
  }

  for (;;) {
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
    if (res.ok) return { ok: true, message: 'Connection successful' }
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
