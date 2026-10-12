import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  localDateKey,
  shiftDateKey,
  summarizeUsage,
  type UsageRecord
} from '../src/main/assistant/usageStats'
import { budgetStatus } from '../src/main/assistant/budget'

function rec(localDate: string, prompt: number, completion: number, cost: number): UsageRecord {
  return {
    createdAt: `${localDate}T12:00:00.000Z`,
    localDate,
    promptTokens: prompt,
    completionTokens: completion,
    costUsd: cost
  }
}

const NOW = new Date('2030-03-15T12:00:00Z')
const TZ = 'UTC'

test('local date keys and calendar-day shifting are DST-safe', () => {
  assert.equal(localDateKey(new Date('2030-03-15T23:30:00Z'), 'UTC'), '2030-03-15')
  assert.equal(shiftDateKey('2030-03-01', -1), '2030-02-28')
  assert.equal(shiftDateKey('2030-12-31', 1), '2031-01-01')
})

test('daily aggregation includes only today', () => {
  const stats = summarizeUsage(
    [rec('2030-03-15', 100, 50, 0.001), rec('2030-03-14', 900, 900, 0.009)],
    NOW,
    { timeZone: TZ }
  )
  assert.equal(stats.today.totalTokens, 150)
  assert.equal(stats.today.promptTokens, 100)
  assert.equal(stats.today.completionTokens, 50)
  assert.equal(stats.today.requests, 1)
})

test('weekly aggregation covers the last 7 calendar days', () => {
  const records = [
    rec('2030-03-15', 10, 10, 0.001), // today
    rec('2030-03-09', 20, 20, 0.002), // 6 days ago (included)
    rec('2030-03-08', 40, 40, 0.004) // 7 days ago (excluded)
  ]
  const stats = summarizeUsage(records, NOW, { timeZone: TZ })
  assert.equal(stats.last7Days.totalTokens, 60)
  assert.equal(stats.last7Days.requests, 2)
})

test('monthly aggregation covers the current calendar month only', () => {
  const records = [
    rec('2030-03-01', 100, 0, 0.001),
    rec('2030-03-15', 0, 100, 0.001),
    rec('2030-02-28', 500, 500, 0.05)
  ]
  const stats = summarizeUsage(records, NOW, { timeZone: TZ })
  assert.equal(stats.monthToDate.totalTokens, 200)
  assert.equal(stats.monthToDate.requests, 2)
})

test('month boundaries: last-30 spans the previous month, month-to-date does not', () => {
  const now = new Date('2030-03-01T12:00:00Z')
  const records = [rec('2030-02-28', 30, 30, 0.003), rec('2030-03-01', 10, 10, 0.001)]
  const stats = summarizeUsage(records, now, { timeZone: TZ })
  assert.equal(stats.today.totalTokens, 20)
  assert.equal(stats.last30Days.totalTokens, 80, 'previous month included in last 30 days')
  assert.equal(stats.monthToDate.totalTokens, 20, 'month-to-date stops at the boundary')
})

test('timezone handling groups by the supplied local timezone', () => {
  const record: UsageRecord = {
    createdAt: '2030-03-15T02:00:00.000Z',
    localDate: null, // legacy row: fall back to createdAt
    promptTokens: 10,
    completionTokens: 10,
    costUsd: 0.001
  }
  const newYork = summarizeUsage([record], NOW, { timeZone: 'America/New_York' })
  const tokyo = summarizeUsage([record], NOW, { timeZone: 'Asia/Tokyo' })

  assert.equal(newYork.today.totalTokens, 0, '02:00Z is the previous day in New York')
  assert.equal(newYork.last7Days.totalTokens, 20)
  assert.equal(tokyo.today.totalTokens, 20, '02:00Z is 11:00 on the same day in Tokyo')
  assert.equal(tokyo.last7Days.totalTokens, 20)
})

test('missing usage metadata and duplicate rows are handled safely', () => {
  const records = [
    rec('2030-03-15', 0, 0, 0), // known zero is still a provider request
    rec('2030-03-15', 100, 0, 0.001),
    rec('2030-03-15', 100, 0, 0.001) // distinct request -> counted
  ]
  const stats = summarizeUsage(records, NOW, { timeZone: TZ })
  assert.equal(stats.today.totalTokens, 200)
  assert.equal(stats.today.requests, 3)
  assert.equal(stats.today.costUsd, 0.002)
})

test('chart series has a continuous, ascending window', () => {
  const stats = summarizeUsage([rec('2030-03-15', 5, 5, 0.0001)], NOW, {
    timeZone: TZ,
    dailyDays: 7
  })
  assert.equal(stats.daily.length, 7)
  assert.equal(stats.daily[0].date, '2030-03-09')
  assert.equal(stats.daily[6].date, '2030-03-15')
  assert.equal(stats.daily[6].totalTokens, 10)
  assert.equal(stats.daily[0].totalTokens, 0)
})

test('budget consistency uses month-to-date cost', () => {
  const stats = summarizeUsage(
    [rec('2030-03-02', 0, 0, 4), rec('2030-02-20', 0, 0, 100)],
    NOW,
    { timeZone: TZ }
  )
  // All recorded costs participate; totals must not hide a request's cost.
  assert.equal(stats.monthToDate.costUsd, 4)
  const withCost = summarizeUsage([rec('2030-03-02', 10, 10, 4)], NOW, { timeZone: TZ })
  const status = budgetStatus(withCost.monthToDate.costUsd, 5)
  assert.equal(status.overBudget, false)
  assert.equal(budgetStatus(5, 5).overBudget, true)
  assert.equal(budgetStatus(6, 5).overBudget, true)
})
