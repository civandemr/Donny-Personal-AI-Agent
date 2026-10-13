import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { coreStateFor } from '../src/renderer/src/lib/coreState'
import { DonnyCore } from '../src/renderer/src/components/DonnyCore'
import { MiniPresence, miniTaskSummary, type MiniPresenceProps } from '../src/renderer/src/views/MiniView'
import { todayISO } from '../src/renderer/src/lib/date'
import type { Task } from '../src/shared/types'
;(globalThis as unknown as { React: unknown }).React = React

const now = Date.parse('2026-10-12T12:00:00Z')
const pending = { status: 'pending' as const, expiresAt: '2026-10-12T12:10:00Z' }

test('Core reflects real generation and unexpired approvals; human approval takes precedence', () => {
  assert.equal(coreStateFor({ streaming: false, proposals: [] }, now), 'idle')
  assert.equal(coreStateFor({ streaming: true, proposals: [] }, now), 'thinking')
  assert.equal(coreStateFor({ streaming: true, proposals: [pending] }, now), 'awaiting-approval')
  for (const status of ['approved', 'rejected', 'failed', 'expired'] as const) {
    assert.equal(coreStateFor({ streaming: false, proposals: [{ ...pending, status }] }, now), 'idle')
  }
  assert.equal(coreStateFor({ streaming: false, proposals: [pending] }, Date.parse(pending.expiresAt)), 'idle')
  assert.equal(coreStateFor({ streaming: true, proposals: [{ ...pending, expiresAt: 'invalid' }] }, now), 'thinking')
})

test('approved Core uses the same local image at 24, 40 and 64pt and labels real states', () => {
  const html = renderToStaticMarkup(React.createElement('div', {}, ...[24, 40, 64].map((size) => React.createElement(DonnyCore, { size, state: 'awaiting-approval', key: size }))))
  for (const size of [24, 40, 64]) assert.match(html, new RegExp(`width="${size}" height="${size}"`))
  assert.equal((html.match(/role="img"/g) ?? []).length, 3)
  assert.match(html, /Donny — Approval needed/)
  const sources = [...html.matchAll(/<img src="([^"]+)"/g)].map((m) => m[1])
  assert.equal(sources.length, 3)
  assert.equal(new Set(sources).size, 1)
  assert.match(sources[0], /donny-core\.png$/)
  assert.match(html, /data-state="awaiting-approval"/)
})

function task(id: number, patch: Partial<Task> = {}): Task {
  return { id, title: `Task ${id}`, notes: '', completed: false, priority: 'medium', category: 'personal', courseId: null, dueDate: todayISO(), dueTime: null, externalId: null, externalSource: null, externalUrl: null, createdAt: '', completedAt: null, ...patch }
}
const base: MiniPresenceProps = {
  actionsId: 'mini-actions-test', actionsOpen: false, onToggleActions() {},
  tasks: [], courses: [], coreState: 'idle', onEdit() {}, onDelete() {}, onOpenChat() {}, onRetry() {}, onToggle() {}, onNewTask() {}, onOpenWorkspace() {}
}

test('Mini preserves legacy overdue, upcoming, urgent, and completion calculations', () => {
  const data = [task(1, { dueDate: '2000-01-01', priority: 'urgent' }), task(2), task(3, { completed: true }), task(4, { dueDate: '2099-01-01' }), task(5, { dueDate: '2000-01-01', externalSource: 'brightspace' })]
  const summary = miniTaskSummary(data)
  assert.deepEqual(summary.overdue.map((t) => t.id), [1])
  assert.deepEqual(summary.upNext.map((t) => t.id), [2, 4])
  assert.equal(summary.urgent.length, 1)
  assert.equal(summary.progress.percent, 50)
})

test('Mini presents empty, loading, error, and approval states without duplicate authorization controls', () => {
  const render = (patch: Partial<MiniPresenceProps>) => renderToStaticMarkup(React.createElement(MiniPresence, { ...base, ...patch }))
  assert.match(render({}), /A little room to breathe/)
  assert.match(render({ loading: true }), /Loading your day/)
  const error = render({ error: 'private diagnostic' })
  assert.match(error, /Couldn’t load your tasks/)
  assert.match(error, />Retry</)
  assert.doesNotMatch(error, /private diagnostic/)
  const approval = render({ coreState: 'awaiting-approval' })
  assert.match(approval, /Review approval in conversation/)
  assert.match(approval, /Approval needed/)
  assert.doesNotMatch(approval, />Approve<|>Reject</)
})

test('Mini task and chat controls call existing callbacks and expose contextual accessible names', () => {
  const calls: unknown[] = []
  const props = { ...base, tasks: [task(1)], onOpenChat: () => calls.push('chat'), onEdit: (t: Task) => calls.push(['edit', t.id]), onDelete: (t: Task) => calls.push(['delete', t.id]), onToggle: (id: number, checked: boolean) => calls.push(['toggle', id, checked]) }
  const tree = MiniPresence(props)
  const elements: React.ReactElement<any>[] = []
  function visit(node: React.ReactNode) {
    React.Children.forEach(node, (child) => {
      if (!React.isValidElement<{ children?: React.ReactNode }>(child)) return
      elements.push(child); visit(child.props.children)
    })
  }
  visit(tree)
  elements.find((e) => e.props.className === 'mini-chat-entry app-no-drag')!.props.onClick()
  elements.find((e) => e.props['aria-label'] === 'Edit Task 1')!.props.onClick()
  elements.find((e) => e.props['aria-label'] === 'Delete Task 1')!.props.onClick()
  elements.find((e) => e.props['aria-label'] === 'Complete Task 1')!.props.onChange(true)
  assert.deepEqual(calls, ['chat', ['edit', 1], ['delete', 1], ['toggle', 1, true]])
})


test('Mini defaults to a presence bar with tasks hidden behind an accessible disclosure', () => {
  const closed = renderToStaticMarkup(React.createElement(MiniPresence, base))
  assert.match(closed, /aria-expanded="false"/)
  assert.match(closed, /aria-controls="mini-actions-test"/)
  assert.match(closed, /id="mini-actions-test" hidden=""/)
  assert.doesNotMatch(closed, /YOUR DESKTOP COMPANION|One thought|Your Second Mind|mini-identity/)
  const open = renderToStaticMarkup(React.createElement(MiniPresence, { ...base, actionsOpen: true }))
  assert.match(open, /aria-expanded="true"/)
  assert.doesNotMatch(open, /id="mini-actions-test" hidden=/)
  let toggles = 0
  const tree = MiniPresence({ ...base, onToggleActions: () => { toggles++ } })
  const bar = React.Children.toArray(tree.props.children)[0] as React.ReactElement<any>
  const disclosure = React.Children.toArray(bar.props.children).find((node) => React.isValidElement<any>(node) && node.props['aria-controls'] === base.actionsId) as React.ReactElement<any>
  disclosure.props.onClick()
  assert.equal(toggles, 1)
})


test('expanded Mini has one conversation entry and routes Add task and Workspace to existing owners', () => {
  const calls: string[] = []
  const props = { ...base, actionsOpen: true, onNewTask: () => calls.push('task'), onOpenWorkspace: () => calls.push('workspace') }
  const html = renderToStaticMarkup(React.createElement(MiniPresence, props))
  assert.doesNotMatch(html, /New chat|microphone|Listening/)
  assert.equal((html.match(/>Chat</g) ?? []).length, 1)
  const tree = MiniPresence(props)
  const nodes: React.ReactElement<any>[] = []
  function visit(node: React.ReactNode) {
    React.Children.forEach(node, child => {
      if (!React.isValidElement<{ children?: React.ReactNode }>(child)) return
      nodes.push(child); visit(child.props.children)
    })
  }
  visit(tree)
  nodes.find(n => n.props.className === 'mini-add-task')!.props.onClick()
  const footer = nodes.find(n => n.props.className === 'mini-footer')!
  ;(React.Children.toArray(footer.props.children)[1] as React.ReactElement<any>).props.onClick()
  assert.deepEqual(calls, ['task', 'workspace'])
})
