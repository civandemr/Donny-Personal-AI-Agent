import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as React from 'react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { TaskRow } from '../src/renderer/src/components/TaskRow'
import {
  clearSelectedTaskId,
  getSelectedTaskId,
  setSelectedTaskId,
  subscribeTaskSelection,
  toggleSelectedTaskId
} from '../src/renderer/src/lib/taskSelection'
import type { Task } from '../src/shared/types'

;(globalThis as unknown as { React?: unknown }).React = React

const TASK: Task = {
  id: 7,
  title: 'Finish essay',
  notes: '',
  completed: false,
  priority: 'high',
  category: 'academic',
  courseId: null,
  dueDate: '2026-10-28',
  dueTime: '14:30',
  externalId: null,
  externalSource: null,
  externalUrl: null,
  createdAt: '2026-10-20T09:00:00.000Z',
  completedAt: null
}

function renderRow(overrides: Partial<React.ComponentProps<typeof TaskRow>> = {}): string {
  return renderToStaticMarkup(
    createElement(TaskRow, {
      task: TASK,
      onToggle() {},
      onEdit() {},
      onDelete() {},
      ...overrides
    })
  )
}

function count(html: string, pattern: RegExp): number {
  return (html.match(pattern) ?? []).length
}

test('default row keeps one completion control, a large hit target, and hidden contextual actions', () => {
  const html = renderRow()
  assert.match(html, /data-task-row/)
  assert.match(html, /tabindex="0"/)
  assert.match(html, /role="group"/)
  assert.match(html, /aria-label="Finish essay"/)
  assert.equal(count(html, /role="checkbox"/g), 1, 'the left circle is the only completion control')
  assert.equal(count(html, /aria-label="Complete Finish essay"/g), 1)
  assert.match(html, /ui-checkbox-hit/)
  assert.match(html, /--checkbox-hit-size:44px/)
  assert.match(html, /Finish essay/)
  assert.match(html, /2:30 PM/)
  assert.match(html, /aria-label="Edit Finish essay"/)
  assert.match(html, /aria-label="Delete Finish essay"/)
  assert.match(html, /pointer-events-none opacity-0/, 'actions stay hidden until hover, focus, or selection')
  assert.doesNotMatch(html, /title="Complete"/)
})

test('selected row is subtly highlighted and reveals one compact Edit/Delete group', () => {
  const html = renderRow({ selected: true })
  assert.match(html, /data-selected="true"/)
  assert.match(html, /is-selected/)
  assert.equal(count(html, /role="checkbox"/g), 1, 'no duplicated completion action')
  assert.equal(count(html, /aria-label="Complete Finish essay"/g), 1)
  assert.match(html, /aria-label="Edit Finish essay"/)
  assert.match(html, /aria-label="Delete Finish essay"/)
  assert.match(html, /opacity-100/)
  assert.doesNotMatch(html, /title="Complete"/)
  assert.match(html, /Finish essay/)
  assert.match(html, /2:30 PM/)
})

test('completed rows expose only the reopen checkbox and no duplicate completion action', () => {
  const html = renderRow({
    selected: true,
    task: { ...TASK, completed: true, completedAt: '2026-10-21T09:00:00.000Z' }
  })
  assert.equal(count(html, /role="checkbox"/g), 1)
  assert.equal(count(html, /aria-label="Reopen Finish essay"/g), 1)
  assert.doesNotMatch(html, /title="Mark incomplete"/)
  assert.match(html, /line-through/)
})

test('row selection is exclusive and toggles off when the same row is chosen again', () => {
  clearSelectedTaskId()
  let notifications = 0
  const unsubscribe = subscribeTaskSelection(() => {
    notifications += 1
  })

  toggleSelectedTaskId(7)
  assert.equal(getSelectedTaskId(), 7)
  toggleSelectedTaskId(7)
  assert.equal(getSelectedTaskId(), null)

  setSelectedTaskId(7)
  setSelectedTaskId(9)
  assert.equal(getSelectedTaskId(), 9, 'choosing another row replaces the previous selection')
  setSelectedTaskId(9)
  assert.equal(notifications, 4, 'no redundant notifications for the same selection')

  unsubscribe()
  clearSelectedTaskId()
})
