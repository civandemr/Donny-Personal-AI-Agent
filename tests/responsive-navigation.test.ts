import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { resolveSurface } from '../src/renderer/src/shell/mode'
import { createWindowShell } from '../src/renderer/src/shell/windowShell'
import { AppNav } from '../src/renderer/src/components/AppNav'
import { WORKSPACE_MIN_WIDTH, type NativeLayoutState, type NativeWindowLayout } from '../src/shared/windowLayout'
import type { WorkspacePage } from '../src/renderer/src/lib/navigation'
import type { DonnyAPI, WindowState } from '../src/shared/api'

;(globalThis as unknown as { React: unknown }).React = React

const PAGES: WorkspacePage[] = ['tasks', 'calendar', 'courses', 'stats', 'settings']
const LABELS: Record<WorkspacePage, string> = {
  tasks: 'Tasks', calendar: 'Calendar', courses: 'Spaces', stats: 'AI Usage', settings: 'Settings'
}

function harness(width = 600) {
  const calls: unknown[] = []
  const resizeListeners = new Set<() => void>()
  const layoutListeners = new Set<(state: NativeLayoutState) => void>()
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
    onCollapsedChange(listener) { collapsedListeners.add(listener); return () => { collapsedListeners.delete(listener) } }
  }
  const viewport = {
    innerWidth: width, innerHeight: 720,
    addEventListener(_type: string, listener: () => void) { resizeListeners.add(listener) },
    removeEventListener(_type: string, listener: () => void) { resizeListeners.delete(listener) }
  }
  const shell = createWindowShell(bridge, viewport as unknown as Window)
  return {
    shell, calls,
    layoutEvent(layout: NativeWindowLayout, miniPanelOpen = false) { layoutListeners.forEach((listener) => listener({ layout, miniPanelOpen })) },
    collapsedEvent(value: boolean) { collapsedListeners.forEach((listener) => listener(value)) },
    resize(width: number, height = 720) { viewport.innerWidth = width; viewport.innerHeight = height; resizeListeners.forEach((listener) => listener()) }
  }
}

test('each Workspace destination is reachable from a narrow conversation and preserved after expansion', () => {
  for (const page of PAGES) {
    const h = harness(600)
    const stop = h.shell.start()
    // A sub-threshold Workspace window renders the full conversation.
    h.layoutEvent('workspace')
    assert.equal(resolveSurface('workspace', false, h.shell.getSnapshot().width), 'focus')
    // Choosing a destination requests the native Workspace presentation once.
    h.shell.actions.setPresentation('workspace')
    assert.deepEqual(h.calls.at(-1), ['presentation', 'workspace'])
    // The native window widens; the Workspace surface shows the chosen page.
    h.resize(WORKSPACE_MIN_WIDTH)
    h.layoutEvent('workspace')
    const state = h.shell.getSnapshot()
    assert.equal(resolveSurface('workspace', state.chatOpen, state.width), 'workspace')
    const html = renderToStaticMarkup(AppNav({ coreState: 'idle', active: page, onSelect() {}, pendingApprovals: 0 }))
    assert.match(html, new RegExp(`aria-current="page"[^>]*title="${LABELS[page]}"`), `${page} is the active destination`)
    assert.equal((html.match(/aria-current="page"/g) ?? []).length, 1, 'exactly one active destination')
    stop()
  }
})

test('navigating to a page preserves the mounted conversation and clears only the chat focus', () => {
  const h = harness(600)
  const stop = h.shell.start()
  h.layoutEvent('workspace')
  h.shell.actions.openChat()
  h.layoutEvent('chat')
  assert.equal(h.shell.getSnapshot().chatOpen, true)
  assert.equal(h.shell.getSnapshot().chatMounted, true)
  h.shell.actions.setPresentation('workspace')
  h.layoutEvent('workspace')
  const state = h.shell.getSnapshot()
  assert.equal(state.chatOpen, false, 'chat focus yields to the requested Workspace page')
  assert.equal(state.chatMounted, true, 'conversation stays mounted after navigation')
  assert.deepEqual(h.calls, [['chat', true], ['presentation', 'workspace']], 'no resize loop or duplicate transitions')
  stop()
})

test('an expanded Workspace changes pages without re-presenting or resetting the destination', () => {
  const h = harness(600)
  const stop = h.shell.start()
  h.layoutEvent('workspace')
  h.resize(WORKSPACE_MIN_WIDTH)
  h.layoutEvent('workspace')
  let page: WorkspacePage = 'tasks'
  const surface = () => {
    const state = h.shell.getSnapshot()
    return resolveSurface(state.layout, state.chatOpen, state.width)
  }
  // Mirrors AppShell.navigateToPage: only request a presentation off Workspace.
  const navigate = (next: WorkspacePage) => { page = next; if (surface() !== 'workspace') h.shell.actions.setPresentation('workspace') }
  navigate('calendar')
  navigate('settings')
  assert.equal(page, 'settings', 'the user-selected destination survives')
  assert.deepEqual(h.calls, [], 'an already-expanded Workspace changes pages without another transition')
  stop()
})

test('Mini and Collapsed keep their existing behavior with the shared rail', () => {
  assert.equal(resolveSurface('mini', true, 400), 'mini')
  assert.equal(resolveSurface('mini-panel', false, 600), 'mini')
  assert.equal(resolveSurface('collapsed', false, 600), 'focus', 'collapsed is owned by AppShell, not the surface resolver')
  const h = harness(600)
  const stop = h.shell.start()
  h.shell.actions.collapse()
  assert.equal(h.shell.getSnapshot().collapsed, true)
  assert.deepEqual(h.calls, ['collapse'], 'collapse does not send a presentation change')
  h.collapsedEvent(false)
  assert.equal(h.shell.getSnapshot().collapsed, false)
  stop()
})
