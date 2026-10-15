import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { resolveMode, resolveNativeMode } from '../src/renderer/src/shell/mode'
import { createWindowShell } from '../src/renderer/src/shell/windowShell'
import { WindowChrome } from '../src/renderer/src/shell/WindowChrome'
import { AssistantPanelToggle } from '../src/renderer/src/components/TitleBar'
import { NativeWindowControls } from '../src/renderer/src/shell/NativeWindowControls'
import type { DonnyAPI, WindowState } from '../src/shared/api'

;(globalThis as unknown as { React: unknown }).React = React

test('legacy boundaries remain exact; collapsed height never becomes a fourth mode', () => {
  for (const [width, layout] of [[320, 'mini'], [519.99, 'mini'], [520, 'medium'], [979.99, 'medium'], [980, 'full'], [1600, 'full']] as const) {
    assert.equal(resolveMode({ width, height: 580 }).layout, layout)
    assert.equal(resolveMode({ width, height: 48 }).layout, layout)
  }
})

test('requested experience survives constraints without changing the legacy router', () => {
  const small = resolveMode({ width: 400, height: 580 }, 'workspace')
  assert.equal(small.requested, 'workspace')
  assert.equal(small.effective, 'mini')
  assert.equal(small.constrained, true)
  assert.equal(resolveMode({ width: 760, height: 580 }, 'workspace').effective, 'focus')
  assert.equal(resolveMode({ width: 980, height: 580 }, 'workspace').effective, 'workspace')
  const narrowIntent = resolveMode({ width: 1200, height: 580 }, 'mini')
  assert.equal(narrowIntent.effective, 'mini')
  assert.equal(narrowIntent.layout, 'full', 'future intent does not masquerade as a new implemented view')
})

function harness() {
  const calls: unknown[] = []
  const resizeListeners = new Set<() => void>()
  const layoutListeners = new Set<(state: import('../src/shared/windowLayout').NativeLayoutState) => void>()
  const collapsedListeners = new Set<(value: boolean) => void>()
  let resolveSnapshot!: (value: WindowState) => void
  const snapshot = new Promise<WindowState>((resolve) => { resolveSnapshot = resolve })
  const bridge: DonnyAPI['window'] = {
    hide() {}, minimize() {}, toggleMaximize() {},
    setPresentation(value) { calls.push(['presentation', value]) },
    setMiniPanel(value) { calls.push(['panel', value]) },
    setMiniEditor(value) { calls.push(['editor', value]) },
    onLayoutChange(listener) { layoutListeners.add(listener); return () => { layoutListeners.delete(listener) } },
    collapse() { calls.push('collapse') },
    expand() { calls.push('expand') },
    setChatLayout(value) { calls.push(['chat', value]) },
    async setAlwaysOnTop(value) { return value },
    getState() { return snapshot },
    onCollapsedChange(listener) {
      collapsedListeners.add(listener)
      return () => { collapsedListeners.delete(listener) }
    }
  }
  const viewport = {
    innerWidth: 460, innerHeight: 580,
    addEventListener(_type: string, listener: () => void) { resizeListeners.add(listener) },
    removeEventListener(_type: string, listener: () => void) { resizeListeners.delete(listener) }
  }
  const shell = createWindowShell(bridge, viewport as unknown as Window)
  return { shell, calls, viewport, resizeListeners, collapsedListeners, layoutListeners,
    layoutEvent(layout: import('../src/shared/windowLayout').NativeWindowLayout, miniPanelOpen = false) { layoutListeners.forEach((listener) => listener({ layout, miniPanelOpen })) },
    snapshot(collapsed: boolean) { resolveSnapshot({ layout: collapsed ? 'collapsed' : 'mini', miniPanelOpen: false, collapsed, isMaximized: false, alwaysOnTop: false }) },
    collapseEvent(value: boolean) { collapsedListeners.forEach((listener) => listener(value)) },
    resize(width: number, height = 580) {
      viewport.innerWidth = width; viewport.innerHeight = height
      resizeListeners.forEach((listener) => listener())
    }
  }
}

test('chat opens/closes once, remains mounted through resize and collapse, and sends no resize IPC', () => {
  const h = harness(); const stop = h.shell.start()
  h.shell.actions.openChat(); h.shell.actions.openChat()
  h.resize(760); h.resize(1100)
  assert.equal(h.shell.getSnapshot().chatOpen, true)
  assert.deepEqual(h.calls, [['chat', true]])
  h.shell.actions.closeChat(); h.shell.actions.closeChat()
  assert.equal(h.shell.getSnapshot().chatMounted, true)
  assert.deepEqual(h.calls, [['chat', true], ['chat', false]])
  h.shell.actions.openChat(); h.shell.actions.collapse()
  assert.equal(h.shell.getSnapshot().collapsed, true)
  assert.equal(h.shell.getSnapshot().chatOpen, false)
  assert.equal(h.shell.getSnapshot().chatMounted, true)
  assert.equal(h.calls.at(-1), 'collapse', 'main process owns exit-chat-before-collapse')
  h.shell.actions.openChat()
  assert.equal(h.calls.at(-1), 'collapse')
  h.shell.actions.expand()
  assert.equal(h.shell.getSnapshot().collapsed, true, 'expand waits for authoritative event')
  h.collapseEvent(false)
  assert.equal(h.shell.getSnapshot().collapsed, false)
  stop()
})

test('snapshot cannot overwrite a newer collapse event or local action', async () => {
  for (const source of ['event', 'action']) {
    const h = harness(); const stop = h.shell.start()
    if (source === 'event') h.collapseEvent(true)
    else h.shell.actions.collapse()
    h.snapshot(false); await Promise.resolve()
    assert.equal(h.shell.getSnapshot().collapsed, true)
    stop()
  }
})

test('initial collapsed snapshot, cleanup, and StrictMode restart have one subscription each', async () => {
  const h = harness()
  let notifications = 0
  const unsubscribe = h.shell.subscribe(() => { notifications++ })
  const stop = h.shell.start()
  assert.equal(h.shell.start(), stop)
  h.snapshot(true); await Promise.resolve()
  assert.equal(h.shell.getSnapshot().collapsed, true)
  stop()
  assert.equal(h.resizeListeners.size, 0)
  assert.equal(h.collapsedListeners.size, 0)
  h.resize(1200)
  assert.equal(h.shell.getSnapshot().width, 460)
  const stopAgain = h.shell.start()
  assert.equal(h.resizeListeners.size, 1)
  assert.equal(h.collapsedListeners.size, 1)
  assert.equal(h.shell.getSnapshot().width, 1200)
  const before = notifications
  h.resize(1200)
  assert.equal(notifications, before, 'unchanged dimensions do not render')
  unsubscribe(); stopAgain()
})

test('disposed initial snapshot is ignored; requested mode is transient across shell instances', async () => {
  const h = harness(); const stop = h.shell.start()
  h.shell.actions.requestMode('workspace'); h.resize(400)
  assert.equal(h.shell.getSnapshot().requestedMode, 'workspace')
  stop(); h.snapshot(true); await Promise.resolve()
  assert.equal(h.shell.getSnapshot().collapsed, false)
  assert.equal(harness().shell.getSnapshot().requestedMode, 'auto')
  assert.deepEqual(h.calls, [])
})

test('chrome has exactly the existing controls, explicit accessible names, and native IPC actions', () => {
  const calls: string[] = []
  ;(globalThis as unknown as { window: unknown }).window = {
    donny: { window: { hide: () => calls.push('hide'), minimize: () => calls.push('minimize'), toggleMaximize: () => calls.push('maximize') } }
  }
  try {
    for (const collapsed of [false, true]) {
      const element = NativeWindowControls({ collapsed })
      const html = renderToStaticMarkup(element)
      assert.equal((html.match(/<button/g) ?? []).length, collapsed ? 2 : 3)
      assert.match(html, /aria-label="Hide window"/)
      assert.match(html, /aria-label="Minimize window"/)
      assert.match(html, /app-no-drag/)
      const children = React.Children.toArray(element.props.children) as React.ReactElement<{ onClick: () => void }>[]
      children.forEach((child) => child.props.onClick())
    }
    assert.deepEqual(calls, ['hide', 'minimize', 'maximize', 'hide', 'minimize'])
  } finally { delete (globalThis as unknown as { window?: unknown }).window }
})


test('assistant panel toggle is compact, labelled and pressed-state aware', () => {
  const calls: string[] = []
  const closed = AssistantPanelToggle({ open: false, onToggle: () => calls.push('toggle') })
  const closedHtml = renderToStaticMarkup(closed)
  assert.match(closedHtml, /donny-assistant-button/)
  assert.match(closedHtml, /donny-assistant-mark/, 'the Donny mark is shown')
  assert.match(closedHtml, />Assistant</)
  assert.match(closedHtml, /aria-label="Show Assistant"/)
  assert.match(closedHtml, /title="Show Assistant"/)
  assert.match(closedHtml, /aria-pressed="false"/)
  assert.doesNotMatch(closedHtml, /Ask Donny/, 'the prominent CTA is gone')

  const openHtml = renderToStaticMarkup(AssistantPanelToggle({ open: true, onToggle: () => calls.push('toggle') }))
  assert.match(openHtml, /aria-label="Hide Assistant"/)
  assert.match(openHtml, /aria-pressed="true"/)

  closed.props.onClick(); closed.props.onClick()
  assert.deepEqual(calls, ['toggle', 'toggle'])
})

test('WindowChrome forwards the shared assistant toggle to the title bar', () => {
  const el = WindowChrome({ collapsed: false, onCollapse() {}, onExpand() {}, onOpenChat() {}, onAddTask() {}, assistantOpen: true, onToggleAssistant() {} })
  assert.equal(el.props.assistantOpen, true)
  assert.equal(typeof el.props.onToggleAssistant, 'function')
  const collapsed = WindowChrome({ collapsed: true, onCollapse() {}, onExpand() {}, onOpenChat() {}, onAddTask() {} })
  assert.notEqual(collapsed.type, el.type)
})

test('WindowChrome routes collapse and expand to a single existing presentation', () => {
  const calls: string[] = []
  const actions = {
    onCollapse: () => calls.push('collapse'), onExpand: () => calls.push('expand'),
    onOpenChat: () => calls.push('chat'), onAddTask: () => calls.push('task')
  }
  const expanded = WindowChrome({ collapsed: false, ...actions })
  const collapsed = WindowChrome({ collapsed: true, ...actions })
  assert.notEqual(expanded.type, collapsed.type)
  expanded.props.onCollapse(); expanded.props.onOpenChat()
  collapsed.props.onExpand(); collapsed.props.onAddTask()
  assert.deepEqual(calls, ['collapse', 'chat', 'expand', 'task'])
})


test('native presentation survives width changes and panel/chat round trips', async () => {
  const h = harness(); const stop = h.shell.start()
  h.shell.actions.setMiniPanel(true)
  h.layoutEvent('mini-panel', true)
  h.resize(1100)
  assert.equal(resolveNativeMode(h.shell.getSnapshot(), h.shell.getSnapshot().layout).layout, 'mini')
  h.shell.actions.openChat(); h.layoutEvent('chat', true)
  assert.equal(h.shell.getSnapshot().chatMounted, true)
  h.shell.actions.closeChat(); h.layoutEvent('mini-panel', true)
  assert.equal(h.shell.getSnapshot().miniPanelOpen, true)
  assert.equal(h.shell.getSnapshot().chatMounted, true)
  h.shell.actions.setPresentation('workspace'); h.layoutEvent('workspace')
  h.resize(400)
  assert.equal(resolveNativeMode(h.shell.getSnapshot(), h.shell.getSnapshot().layout).layout, 'medium')
  h.snapshot(false); await Promise.resolve()
  assert.equal(h.shell.getSnapshot().layout, 'workspace', 'late initial response cannot overwrite a newer layout')
  stop(); assert.equal(h.layoutListeners.size, 0)
})

test('late initial snapshot does not close a newly opened chat', async () => {
  const h = harness(); const stop = h.shell.start()
  h.shell.actions.openChat(); h.snapshot(false); await Promise.resolve()
  assert.equal(h.shell.getSnapshot().chatOpen, true)
  stop()
})
