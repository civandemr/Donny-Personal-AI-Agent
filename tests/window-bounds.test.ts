import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import vm from 'node:vm'

// Exercise the real main-process implementation with Electron and
// persistence replaced at module boundaries. No app, SQLite, or user data opens.
const bundled = await build({
  entryPoints: ['src/main/window.ts'], bundle: true, write: false,
  platform: 'node', format: 'cjs', define: { __DONNY_DEV__: 'true', __DONNY_CHANNEL__: '"dev"' },
  plugins: [{ name: 'window-test-boundaries', setup(builder) {
    builder.onResolve({ filter: /^electron$|^\.\/db\/preferences$/ }, (args) => ({ path: args.path, namespace: 'mock' }))
    builder.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({
      contents: args.path === 'electron'
        ? 'module.exports = __mocks.electron'
        : 'module.exports = __mocks.preferences', loader: 'js'
    }))
  } }]
})
const require = createRequire(import.meta.url)
interface Rect { x: number; y: number; width: number; height: number }
const initial: Rect = { x: 100, y: 120, width: 460, height: 580 }

function harness(saved: Rect | null = initial, workArea: Rect = { x: 0, y: 0, width: 1920, height: 1080 }, raw: Record<string, string> = {}) {
  const writes: Rect[] = []
  const prefs = { ...raw }
  const displayListeners = new Map<string, () => void>()
  const messages: unknown[][] = []
  const timers = new Map<number, () => void>()
  let timerId = 0
  let bounds = saved ? { ...saved } : null
  class FakeWindow {
    bounds: Rect
    minimum: number[]; maximum = [100000, 100000]
    maximized = false
    normal: Rect | null = null
    boundsChanges = 0
    handlers = new Map<string, () => void>()
    webContents = {
      send: (...args: unknown[]) => messages.push(args),
      on() {}, setWindowOpenHandler() {}
    }
    constructor(public options: Record<string, unknown>) {
      this.bounds = { x: Number(options.x ?? 100), y: Number(options.y ?? 120), width: Number(options.width), height: Number(options.height) }
      this.minimum = [Number(options.minWidth), Number(options.minHeight)]
    }
    getBounds() { return { ...this.bounds } }
    getNormalBounds() { return { ...(this.normal ?? this.bounds) } }
    setBounds(value: Rect) {
      assert.ok(value.width >= this.minimum[0] && value.height >= this.minimum[1], 'release old minimum before resizing')
      assert.ok(value.width <= this.maximum[0] && value.height <= this.maximum[1], 'release old maximum before resizing')
      this.boundsChanges++; this.bounds = { ...value }; this.handlers.get('resize')?.()
    }
    setMinimumSize(...values: number[]) { this.minimum = values }
    setMaximumSize(...values: number[]) { this.maximum = values }
    isDestroyed() { return false }
    isMaximized() { return this.maximized }
    maximize() { this.normal = { ...this.bounds }; this.maximized = true; this.bounds = { ...workArea }; this.handlers.get('resize')?.() }
    unmaximize() { this.maximized = false; if (this.normal) this.bounds = { ...this.normal }; this.normal = null }
    once() {}
    on(name: string, listener: () => void) { this.handlers.set(name, listener) }
    loadFile() {}
    loadURL() {}
    show() {}
  }
  const module = { exports: {} as Record<string, (...args: any[]) => any> }
  vm.runInNewContext(bundled.outputFiles[0].text, {
    module, exports: module.exports, require, __dirname: '/synthetic/out/main',
    process: { env: {} }, console, URL,
    setTimeout: (callback: () => void) => { timers.set(++timerId, callback); return timerId },
    clearTimeout: (id: number) => timers.delete(id),
    __mocks: {
      electron: { BrowserWindow: FakeWindow, shell: {}, session: {}, screen: { getDisplayMatching: () => ({ workArea }), on: (event: string, listener: () => void) => displayListeners.set(event, listener), removeListener: (event: string) => displayListeners.delete(event) } },
      preferences: {
        getRawPref: (key: string) => prefs[key] ?? null,
        setRawPref: (key: string, value: string) => { prefs[key] = value },
        getWindowBounds: () => bounds,
        setWindowBounds: (value: Rect) => { bounds = { ...value }; writes.push(bounds) },
        getPreferences: () => ({ alwaysOnTop: true, accent: '#6bd3c6' })
      }
    }
  })
  const api = module.exports
  const window = api.createMainWindow() as FakeWindow
  return { api, window, writes, messages, prefs, displayListeners,
    saved: () => bounds,
    changeDisplay(area: Rect) { Object.assign(workArea, area); displayListeners.get('display-metrics-changed')?.() },
    flush() { const pending = [...timers.values()]; timers.clear(); pending.forEach((callback) => callback()) }
  }
}

const compact = { ...initial, width: 390, height: 92 }

test('first launch wraps Mini at 390 x 92 and retains existing workspace bounds', () => {
  const h = harness()
  assert.deepEqual(h.window.getBounds(), compact)
  assert.deepEqual(h.window.minimum, [320, 92])
  assert.deepEqual(h.window.maximum, [500, 92])
  assert.equal(h.window.options.alwaysOnTop, true)
  assert.equal(h.window.options.frame, false)
  assert.equal(h.window.options.transparent, true)
  assert.equal(h.window.options.backgroundColor, '#00000000')
  assert.equal(h.window.options.title, 'Donny Dev')
  h.flush(); assert.deepEqual(h.saved(), initial); assert.deepEqual(h.writes, [])
  const fresh = harness(null)
  assert.equal(fresh.window.bounds.width, 390)
  assert.equal(fresh.window.bounds.height, 92)
})

test('panel expands once and restores compact size without resize feedback or workspace writes', () => {
  const h = harness()
  h.api.setMiniPanel(true); h.api.setMiniPanel(true); h.flush()
  assert.deepEqual(h.window.getBounds(), { ...compact, height: 376 })
  assert.equal(h.window.boundsChanges, 2)
  assert.equal(h.api.getWindowLayout().layout, 'mini-panel')
  h.api.setMiniPanel(false); h.api.setMiniPanel(false); h.flush()
  assert.deepEqual(h.window.getBounds(), compact)
  assert.equal(h.window.boundsChanges, 3)
  assert.deepEqual(h.writes, [])
})

test('chat restores compact or expanded pre-chat bounds after arbitrary chat resizing', () => {
  for (const panel of [false, true]) {
    const h = harness(); h.api.setMiniPanel(panel)
    const before = h.window.getBounds()
    h.api.setChatLayout(true); h.api.setChatLayout(true)
    assert.deepEqual(h.window.getBounds(), { ...compact, width: 760, height: 560 })
    h.window.setBounds({ x: 200, y: 200, width: 1200, height: 800 })
    h.flush(); assert.equal(h.writes.length, 0)
    h.api.setChatLayout(false); h.api.setChatLayout(false)
    assert.deepEqual(h.window.getBounds(), before)
    assert.equal(h.api.getWindowLayout().miniPanelOpen, panel)
    h.flush(); assert.deepEqual(h.writes, [])
  }
})

test('collapse remains 48px, exits chat, preserves panel intent and follows dragging', () => {
  const h = harness(); h.api.setMiniPanel(true)
  h.api.setChatLayout(true); h.api.collapseWindow(); h.flush()
  assert.equal(h.api.isChatLayout(), false)
  assert.equal(h.api.isCollapsedWindow(), true)
  assert.deepEqual(h.window.minimum, [320, 48])
  assert.deepEqual(h.window.maximum, [100000, 48])
  assert.deepEqual(h.window.getBounds(), { ...compact, height: 48 })
  h.api.collapseWindow(); h.api.setChatLayout(true); h.api.setMiniPanel(false)
  assert.equal(h.window.bounds.height, 48)
  h.window.setBounds({ ...compact, x: 300, y: 350, height: 48 })
  h.api.expandWindow()
  assert.deepEqual(h.window.getBounds(), { ...compact, x: 300, y: 350, height: 376 })
  h.api.setMiniPanel(false)
  assert.deepEqual(h.window.getBounds(), { ...compact, x: 300, y: 350 })
  assert.deepEqual(h.writes, [])
})

test('workspace size is isolated from mini, editor, chat and collapsed bounds across restart', () => {
  const saved = { x: 40, y: 60, width: 1100, height: 740 }
  const h = harness(saved)
  h.api.setWindowPresentation('workspace')
  assert.deepEqual(h.window.getBounds(), saved)
  const resized = { ...saved, width: 900 }
  h.window.setBounds(resized); h.flush()
  h.api.setWindowPresentation('mini')
  h.window.setBounds({ ...h.window.getBounds(), x: 230, y: 160 }); h.flush()
  h.api.setMiniPanel(true); h.api.setMiniEditor(true)
  h.api.setChatLayout(true); h.api.collapseWindow(); h.flush()
  assert.deepEqual(h.saved(), resized)
  const restarted = harness(h.saved(), undefined, h.prefs)
  assert.deepEqual(restarted.window.getBounds(), { x: 230, y: 160, width: 390, height: 92 })
  assert.equal(restarted.api.isCollapsedWindow(), false)
  assert.equal(restarted.api.isChatLayout(), false)
  restarted.api.setWindowPresentation('workspace')
  assert.deepEqual(restarted.window.getBounds(), resized)
  const workspaceRestart = harness(restarted.saved(), undefined, restarted.prefs)
  assert.deepEqual(workspaceRestart.window.getBounds(), resized)
})

test('narrow workspace widens for a requested page without clobbering the preferred dimensions', () => {
  const saved = { x: 100, y: 120, width: 1040, height: 720 }
  const h = harness(saved)
  h.api.setWindowPresentation('workspace')
  assert.deepEqual(h.window.getBounds(), saved)
  // Dragging the workspace window below the surface threshold renders the
  // conversation; the destination click must widen it back so the page shows.
  h.window.setBounds({ ...saved, width: 600 }); h.flush()
  assert.equal(h.window.getBounds().width, 600)
  assert.deepEqual(h.saved(), saved, 'a sub-threshold resize is not stored as the Workspace preference')
  h.api.setWindowPresentation('workspace'); h.flush()
  const bounds = h.window.getBounds()
  assert.ok(bounds.width >= 760, 'selecting a Workspace destination expands a narrow window')
  assert.deepEqual(h.saved(), saved, 'automatic expansion never overwrites the preferred Workspace dimensions')
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 1920 && bounds.y >= 0 && bounds.y + bounds.height <= 1080)
  // A repeated request is a no-op once the window is wide again (no resize loop).
  h.api.setWindowPresentation('workspace')
  assert.deepEqual(h.window.getBounds(), bounds)
})

test('narrow workspace expansion respects the display work area on small screens', () => {
  const saved = { x: 20, y: 20, width: 1040, height: 720 }
  const h = harness(saved, { x: 0, y: 0, width: 640, height: 480 })
  h.api.setWindowPresentation('workspace')
  h.window.setBounds({ x: 20, y: 20, width: 560, height: 460 }); h.flush()
  h.api.setWindowPresentation('workspace'); h.flush()
  const bounds = h.window.getBounds()
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 640)
  assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 480)
  assert.ok(h.window.minimum[0] <= bounds.width && h.window.maximum[0] >= bounds.width)
})

test('editor gets bounded vertical room and returns to the underlying panel or compact state', () => {
  for (const panel of [false, true]) {
    const h = harness(); h.api.setMiniPanel(panel); h.api.setMiniEditor(true)
    assert.equal(h.window.bounds.height, 640)
    h.api.setMiniEditor(false)
    assert.equal(h.window.bounds.height, panel ? 376 : 92)
    h.api.setMiniEditor(true); h.api.collapseWindow(); h.api.expandWindow()
    assert.equal(h.window.bounds.height, panel ? 376 : 92)
  }
})

test('small screens clamp every layout and constraints; panel close restores its original anchor', () => {
  const saved = { x: 1700, y: 950, width: 1100, height: 800 }
  const h = harness(saved)
  const before = h.window.getBounds()
  h.api.setMiniPanel(true)
  assert.equal(h.window.bounds.y, 704)
  h.api.setMiniPanel(false); assert.deepEqual(h.window.getBounds(), before)
  h.changeDisplay({ x: -600, y: 0, width: 600, height: 400 })
  for (const action of [() => h.api.setMiniPanel(true), () => h.api.setMiniEditor(true), () => h.api.setChatLayout(true), () => h.api.setChatLayout(false), () => h.api.collapseWindow(), () => h.api.expandWindow(), () => h.api.setWindowPresentation('workspace')]) {
    action()
    const b = h.window.getBounds()
    assert.ok(b.x >= -600 && b.x + b.width <= 0 && b.y >= 0 && b.y + b.height <= 400)
    assert.ok(h.window.minimum[0] <= b.width && h.window.minimum[1] <= b.height)
    assert.ok(h.window.maximum[0] >= b.width && h.window.maximum[1] >= b.height)
  }
})

test('maximized workspace survives chat/collapse/display transitions with normal bounds intact', () => {
  const saved = { x: 100, y: 120, width: 1100, height: 740 }
  const h = harness(saved)
  h.api.toggleMaximize()
  assert.equal(h.api.getWindowLayout().layout, 'workspace')
  assert.equal(h.api.isMaximized(), true)
  h.api.setChatLayout(true); h.api.setChatLayout(false)
  assert.equal(h.api.isMaximized(), true)
  h.api.collapseWindow(); assert.equal(h.window.bounds.height, 48)
  h.api.expandWindow(); assert.equal(h.api.isMaximized(), true)
  h.changeDisplay({ x: 0, y: 0, width: 1600, height: 1000 })
  assert.equal(h.api.isMaximized(), true)
  h.api.toggleMaximize()
  assert.deepEqual(h.window.getBounds(), saved)
  h.api.setWindowPresentation('mini'); assert.deepEqual(h.saved(), saved)
})

test('closing/reopening cleans up display listeners and resets transient layout', () => {
  const h = harness(); h.api.setMiniPanel(true)
  h.window.handlers.get('close')?.(); h.window.handlers.get('closed')?.()
  assert.equal(h.displayListeners.size, 0)
  const reopened = h.api.createMainWindow()
  assert.equal(reopened.bounds.height, 92)
  assert.equal(h.displayListeners.size, 2)
  h.flush(); assert.deepEqual(h.writes, [])
})
