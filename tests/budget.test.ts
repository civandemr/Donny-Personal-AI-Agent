import { test } from 'node:test'
import assert from 'node:assert/strict'
import { budgetStatus } from '../src/main/assistant/budget'

test('budget boundary: zero, invalid and missing settings never block', () => {
  for (const raw of [0, -5, NaN, Infinity, -Infinity]) {
    const status = budgetStatus(100, raw)
    assert.equal(status.budgetUsd, 0, `raw=${String(raw)}`)
    assert.equal(status.overBudget, false, `raw=${String(raw)}`)
    assert.equal(status.nearBudget, false, `raw=${String(raw)}`)
  }
})

test('budget boundary: near and over thresholds', () => {
  assert.equal(budgetStatus(0, 10).overBudget, false)
  assert.equal(budgetStatus(7.9, 10).nearBudget, false)
  assert.equal(budgetStatus(8, 10).nearBudget, true)
  assert.equal(budgetStatus(8, 10).overBudget, false)
  assert.equal(budgetStatus(9.99, 10).overBudget, false)
  assert.equal(budgetStatus(10, 10).overBudget, true)
  assert.equal(budgetStatus(10, 10).nearBudget, false)
  assert.equal(budgetStatus(11, 10).overBudget, true)
})

test('budget boundary: invalid month cost is treated as zero', () => {
  assert.equal(budgetStatus(NaN, 10).overBudget, false)
  assert.equal(budgetStatus(-3, 10).overBudget, false)
  assert.equal(budgetStatus(Infinity, 10).overBudget, false)
})
