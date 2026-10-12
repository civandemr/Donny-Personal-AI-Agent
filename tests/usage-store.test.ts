import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { setupDb } from './helpers'
import { getDb } from '../src/main/db'
import { queryUsageRecords, recordUsage } from '../src/main/assistant/usageStore'
import { localDateKey } from '../src/main/assistant/usageStats'

let ctx: { dir: string; cleanup: () => void }

before(() => {
  ctx = setupDb()
})

after(() => {
  ctx.cleanup()
})

function rowCount(): number {
  const row = getDb().prepare('SELECT COUNT(*) AS n FROM ai_usage').get() as unknown as {
    n: number
  }
  return row.n
}

test('a usage record stores its local calendar date', () => {
  const at = new Date(2030, 0, 2, 12, 0, 0)
  const before = rowCount()
  assert.equal(recordUsage(1, 'deepseek-flash', 100, 50, 0.001, { at }), true)
  assert.equal(rowCount(), before + 1)

  const row = getDb()
    .prepare('SELECT local_date, prompt_tokens, completion_tokens, cost_usd FROM ai_usage ORDER BY id DESC LIMIT 1')
    .get() as unknown as {
    local_date: string
    prompt_tokens: number
    completion_tokens: number
    cost_usd: number
  }
  assert.equal(row.local_date, localDateKey(at))
  assert.equal(row.prompt_tokens, 100)
  assert.equal(row.completion_tokens, 50)
  assert.equal(row.cost_usd, 0.001)
})

test('the same request key is never accounted twice', () => {
  const before = rowCount()
  assert.equal(recordUsage(1, 'm', 10, 10, 0.001, { requestKey: 'req-1' }), true)
  assert.equal(recordUsage(1, 'm', 10, 10, 0.001, { requestKey: 'req-1' }), false)
  assert.equal(rowCount(), before + 1)
})

test('distinct request keys create distinct rows', () => {
  const before = rowCount()
  assert.equal(recordUsage(1, 'm', 10, 10, 0.001, { requestKey: 'req-a' }), true)
  assert.equal(recordUsage(1, 'm', 20, 20, 0.002, { requestKey: 'req-b' }), true)
  assert.equal(rowCount(), before + 2)
})

test('known zero is distinct from missing or invalid provider metadata', () => {
  const before = rowCount()
  assert.equal(recordUsage(1, 'm', 0, 0, 0), true)
  assert.equal(recordUsage(1, 'm', NaN, undefined as unknown as number, -5), true)
  assert.equal(rowCount(), before + 2)
  const rows = queryUsageRecords().slice(-2)
  assert.equal(rows[0].promptTokens, 0)
  assert.equal(rows[1].promptTokens, null)
  assert.equal(rows[1].completionTokens, null)
})

test('queryUsageRecords returns the persisted shape', () => {
  const records = queryUsageRecords()
  assert.ok(records.length > 0)
  for (const record of records) {
    assert.equal(typeof record.createdAt, 'string')
    assert.ok(record.promptTokens === null || typeof record.promptTokens === 'number')
    assert.ok(record.completionTokens === null || typeof record.completionTokens === 'number')
    assert.equal(typeof record.costUsd, 'number')
  }
})
