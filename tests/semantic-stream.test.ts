import { test } from 'node:test'
import assert from 'node:assert/strict'
import { streamChatCompletion } from '../src/main/assistant/deepseek'

test('forced semantic tool uses non-thinking mode and parses streamed argument fragments', async () => {
  const plan = { kind: 'action', language: 'en', actionType: 'update_task', target: { kind: 'context' }, fields: { dueTime: '15:00' } }
  const args = JSON.stringify(plan)
  let requests = 0
  const fetchImpl: typeof fetch = async (_url, init) => {
    requests++
    const body = JSON.parse(String(init?.body))
    assert.deepEqual(body.tool_choice, { type: 'function', function: { name: 'interpret_task_request' } })
    assert.deepEqual(body.thinking, { type: 'disabled' }, 'forced tool selection requires non-thinking mode')
    assert.equal(body.messages[0].content, 'can ou fix that its at 3 pm')
    const chunks = [
      { choices: [{ delta: { tool_calls: [{ index: 0, id: 'intent1', function: { name: 'interpret_task_request', arguments: args.slice(0, 35) } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: args.slice(35) } }] }, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 42, completion_tokens: 17 } }
    ]
    const data = chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n'
    return new Response(new ReadableStream({ start(controller) {
      // Split transport chunks independently from tool argument / SSE boundaries.
      for (let i = 0; i < data.length; i += 11) controller.enqueue(new TextEncoder().encode(data.slice(i, i + 11)))
      controller.close()
    } }))
  }
  const result = await streamChatCompletion({
    apiKey: 'synthetic-key', model: 'mock-model', maxOutputTokens: 500, signal: new AbortController().signal,
    messages: [{ role: 'user', content: 'can ou fix that its at 3 pm' }],
    tools: [{ type: 'function', function: { name: 'interpret_task_request' } }],
    toolChoice: { type: 'function', function: { name: 'interpret_task_request' } }, fetchImpl
  })
  assert.equal(requests, 1); assert.equal(result.toolCalls.length, 1)
  assert.deepEqual(JSON.parse(result.toolCalls[0].function.arguments), plan)
  assert.deepEqual(result.usage, { promptTokens: 42, completionTokens: 17 })
})
