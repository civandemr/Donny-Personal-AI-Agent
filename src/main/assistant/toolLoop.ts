import type { ChatCompletionMessage, ToolCall } from './deepseek'
import type { ToolResult } from './tools'

/**
 * Bounded, read-only tool-calling loop.
 *
 * Pure module (no Electron, no network) so it can be unit-tested with injected
 * `callModel` / `executeTool` functions. Guarantees:
 *  - at most `maxIterations` model turns
 *  - at most `maxToolCalls` tool executions per user request
 */

export interface ModelTurn {
  content: string
  toolCalls: ToolCall[]
  promptTokens: number | null
  completionTokens: number | null
}

export interface ToolLoopOptions {
  messages: ChatCompletionMessage[]
  callModel: (messages: ChatCompletionMessage[]) => Promise<ModelTurn>
  executeTool: (name: string, args: unknown) => ToolResult
  onTool?: (name: string) => void
  onUsage?: (promptTokens: number | null, completionTokens: number | null) => void
  maxIterations?: number
  maxToolCalls?: number
  limitMessage?: string
}

export interface ToolLoopResult {
  content: string
  iterations: number
  toolCallCount: number
  stoppedByLimit: boolean
}

function parseArgs(raw: string): Record<string, unknown> {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export async function runToolLoop(opts: ToolLoopOptions): Promise<ToolLoopResult> {
  const maxIterations = opts.maxIterations ?? 4
  const maxToolCalls = opts.maxToolCalls ?? 6
  const limitMessage =
    opts.limitMessage ??
    'I reached the limit for looking things up in one turn. Please ask a more specific question.'

  let toolCallCount = 0
  let lastContent = ''

  for (let iteration = 0; iteration < maxIterations; iteration++) {
    const turn = await opts.callModel(opts.messages)
    lastContent = turn.content
    opts.onUsage?.(turn.promptTokens, turn.completionTokens)

    if (turn.toolCalls.length === 0) {
      return { content: turn.content, iterations: iteration + 1, toolCallCount, stoppedByLimit: false }
    }

    toolCallCount += turn.toolCalls.length
    if (toolCallCount > maxToolCalls) {
      return {
        content: turn.content || limitMessage,
        iterations: iteration + 1,
        toolCallCount,
        stoppedByLimit: true
      }
    }

    opts.messages.push({
      role: 'assistant',
      content: turn.content || null,
      tool_calls: turn.toolCalls
    })
    for (const call of turn.toolCalls) {
      opts.onTool?.(call.function.name)
      const result = opts.executeTool(call.function.name, parseArgs(call.function.arguments))
      opts.messages.push({
        role: 'tool',
        tool_call_id: call.id,
        content: JSON.stringify(result.ok ? result.data : { error: result.error })
      })
    }
  }

  return {
    content: lastContent || limitMessage,
    iterations: maxIterations,
    toolCallCount,
    stoppedByLimit: true
  }
}
