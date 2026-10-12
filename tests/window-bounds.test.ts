import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import vm from 'node:vm'

// Exercise the real, unchanged main-process implementation with Electron and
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

function harness(saved: Rect | null = initial, workArea: Rect = { x: 0, y: 0, width: 1920, height: 1080 }) {
  const writes: Rect[] = []
  const messages: unknown[][] = []
  const timers = new Map<number, () => void>()
  let timerId = 0
  let bounds = saved ? { ...saved } : null
  class FakeWindow {
    bounds: Rect
    minimum: number[]; maximum = [100000, 100000]
    maximized = false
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
    setBounds(value: Rect) { this.bounds = { ...value }; this.handlers.get('resize')?.() }
    setMinimumSize(...values: number[]) { this.minimum = values }
    setMaximumSize(...values: number[]) { this.maximum = values }
    isDestroyed() { return false }
    isMaximized() { return this.maximized }
    maximize() { this.maximized = true }
    unmaximize() { this.maximized = false }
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
      electron: { BrowserWindow: FakeWindow, shell: {}, session: {}, screen: { getDisplayMatching: () => ({ workArea }) } },
      preferences: {
        getWindowBounds: () => bounds,
        setWindowBounds: (value: Rect) => { bounds = { ...value }; writes.push(bounds) },
        getPreferences: () => ({ alwaysOnTop: true, accent: '#6bd3c6' })
      }
    }
  })
  const api = module.exports
  const window = api.createMainWindow() as FakeWindow
  return { api, window, writes, messages,
    flush() { const pending = [...timers.values()]; timers.clear(); pending.forEach((callback) => callback()) }
  }
}

test('chat enlarges once, skips preference writes, and restores original bounds after manual resizing', () => {
  const h = harness()
  h.api.setChatLayout(true)
  assert.deepEqual(h.window.getBounds(), { ...initial, width: 760 })
  h.api.setChatLayout(true)
  h.window.setBounds({ x: 200, y: 200, width: 1200, height: 800 })
  h.flush(); assert.equal(h.writes.length, 0)
  h.api.setChatLayout(false)
  assert.deepEqual(h.window.getBounds(), initial)
  h.flush(); assert.deepEqual(h.writes, [initial])
  h.api.setChatLayout(false)
  assert.deepEqual(h.window.getBounds(), initial)
})

test('collapse from chat restores widget bounds before saving, enforces 48px height, and expands back', () => {
  const h = harness()
  h.api.setChatLayout(true); h.api.collapseWindow(); h.flush()
  assert.equal(h.api.isChatLayout(), false)
  assert.equal(h.api.isCollapsedWindow(), true)
  assert.deepEqual(h.writes, [initial])
  assert.deepEqual(h.window.minimum, [320, 48])
  assert.deepEqual(h.window.maximum, [100000, 48])
  assert.deepEqual(h.window.getBounds(), { ...initial, height: 48 })
  h.api.collapseWindow(); assert.equal(h.writes.length, 1)
  h.api.expandWindow()
  assert.deepEqual(h.window.getBounds(), initial)
  assert.deepEqual(h.window.minimum, [320, 360])
  assert.deepEqual(h.window.maximum, [100000, 100000])
  assert.deepEqual(h.messages, [['window:collapsed', true], ['window:collapsed', false]])
})

test('existing saved preferences and defaults load unchanged; normal resizes persist', () => {
  const saved = { x: 40, y: 60, width: 1100, height: 740 }
  const h = harness(saved)
  assert.deepEqual(h.window.getBounds(), saved)
  assert.equal(h.window.options.alwaysOnTop, true)
  assert.equal(h.window.options.frame, false)
  assert.equal(h.window.options.title, 'Donny Dev')
  h.window.setBounds({ ...saved, width: 900 }); h.flush()
  assert.deepEqual(h.writes, [{ ...saved, width: 900 }])
  const fresh = harness(null)
  assert.equal(fresh.window.bounds.width, 460)
  assert.equal(fresh.window.bounds.height, 580)
})

test('large chat windows are not enlarged; restoring bounds clamps to current work area', () => {
  const saved = { x: 100, y: 120, width: 1200, height: 800 }
  const h = harness(saved)
  h.api.setChatLayout(true)
  assert.deepEqual(h.window.getBounds(), saved)
  const area = { x: 0, y: 0, width: 800, height: 600 }
  const smallDisplay = harness(saved, area)
  smallDisplay.api.setChatLayout(true); smallDisplay.api.setChatLayout(false)
  assert.deepEqual(smallDisplay.window.getBounds(), area)
})

test('maximize toggles remain native and collapse unmaximizes before height constraints', () => {
  const h = harness()
  h.api.toggleMaximize(); assert.equal(h.api.isMaximized(), true)
  h.api.toggleMaximize(); assert.equal(h.api.isMaximized(), false)
  h.api.toggleMaximize(); h.api.collapseWindow()
  assert.equal(h.api.isMaximized(), false)
  assert.equal(h.window.bounds.height, 48)
})
