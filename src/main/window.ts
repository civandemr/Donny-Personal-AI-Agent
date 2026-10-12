import { BrowserWindow, shell, session, screen } from 'electron'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { getWindowBounds, setWindowBounds, getPreferences } from './db/preferences'
import { DISPLAY_NAME } from './runtimeConfig'
import { isAllowedNavigation, resolveExternalOpen } from './navigation'

let mainWindow: BrowserWindow | null = null

const MIN_WIDTH = 320
const MIN_HEIGHT = 360
const DEFAULT_WIDTH = 460
const DEFAULT_HEIGHT = 580
export const COLLAPSED_HEIGHT = 48
const NO_MAX = 100000

let isCollapsed = false
let expandedBounds: { x: number; y: number; width: number; height: number } | null = null

// Chat layout: when active, the window is expanded to a chat-friendly size if
// needed, and the previous widget bounds are remembered to restore on exit.
const CHAT_MIN_WIDTH = 760
const CHAT_MIN_HEIGHT = 560
let chatLayout = false
let preChatBounds: Rect | null = null

export function getMainWindow(): BrowserWindow | null {
  return mainWindow
}

export function isCollapsedWindow(): boolean {
  return isCollapsed
}

export function isChatLayout(): boolean {
  return chatLayout
}

/**
 * Enter or leave the chat layout. On entry, the current (widget) bounds are
 * remembered and the window is enlarged only if it is too small for chat.
 * On exit, the previous widget bounds are restored.
 */
export function setChatLayout(enabled: boolean): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (enabled === chatLayout) return

  if (enabled) {
    const cur = mainWindow.getBounds()
    preChatBounds = { x: cur.x, y: cur.y, width: cur.width, height: cur.height }
    chatLayout = true
    if (cur.width < CHAT_MIN_WIDTH || cur.height < CHAT_MIN_HEIGHT) {
      mainWindow.setBounds(
        clampToVisible({
          x: cur.x,
          y: cur.y,
          width: Math.max(cur.width, CHAT_MIN_WIDTH),
          height: Math.max(cur.height, CHAT_MIN_HEIGHT)
        })
      )
    }
  } else {
    chatLayout = false
    if (preChatBounds) {
      mainWindow.setBounds(clampToVisible(preChatBounds))
      preChatBounds = null
    }
  }
}

export function applyContentSecurityPolicy(): void {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'"
        ]
      }
    })
  })
}

interface Rect {
  x: number
  y: number
  width: number
  height: number
}

function clampToVisible(bounds: Rect): Rect {
  const display = screen.getDisplayMatching(bounds) || screen.getPrimaryDisplay()
  const area = display.workArea
  const width = Math.min(bounds.width, area.width)
  const height = Math.min(bounds.height, area.height)
  const x = Math.min(Math.max(bounds.x, area.x), area.x + area.width - width)
  const y = Math.min(Math.max(bounds.y, area.y), area.y + area.height - height)
  return { x, y, width, height }
}

function saveBounds(): void {
  if (!mainWindow || mainWindow.isDestroyed() || isCollapsed || chatLayout) return
  const bounds = mainWindow.getBounds()
  setWindowBounds({ x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height })
}

let saveTimer: ReturnType<typeof setTimeout> | null = null
function scheduleSaveBounds(): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(saveBounds, 300)
}

export function collapseWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed() || isCollapsed) return
  if (chatLayout) setChatLayout(false)
  if (mainWindow.isMaximized()) mainWindow.unmaximize()
  const bounds = mainWindow.getBounds()
  expandedBounds = { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
  setWindowBounds(expandedBounds)
  isCollapsed = true

  mainWindow.setMinimumSize(MIN_WIDTH, COLLAPSED_HEIGHT)
  mainWindow.setMaximumSize(NO_MAX, COLLAPSED_HEIGHT)

  const collapsed = clampToVisible({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: COLLAPSED_HEIGHT
  })
  mainWindow.setBounds(collapsed)
  mainWindow.webContents.send('window:collapsed', true)
}

export function expandWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed() || !isCollapsed) return
  isCollapsed = false

  mainWindow.setMinimumSize(MIN_WIDTH, MIN_HEIGHT)
  mainWindow.setMaximumSize(NO_MAX, NO_MAX)

  const current = mainWindow.getBounds()
  const saved = expandedBounds ?? getWindowBounds()
  const target: Rect = {
    x: saved?.x ?? current.x,
    y: saved?.y ?? current.y,
    width: saved?.width ?? DEFAULT_WIDTH,
    height: saved?.height ?? DEFAULT_HEIGHT
  }
  mainWindow.setBounds(clampToVisible(target))
  mainWindow.webContents.send('window:collapsed', false)
}

export function createMainWindow(): BrowserWindow {
  const saved = getWindowBounds()
  const prefs = getPreferences()

  mainWindow = new BrowserWindow({
    width: saved?.width ?? DEFAULT_WIDTH,
    height: saved?.height ?? DEFAULT_HEIGHT,
    x: saved?.x,
    y: saved?.y,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    frame: false,
    hasShadow: true,
    roundedCorners: true,
    resizable: true,
    alwaysOnTop: prefs.alwaysOnTop,
    backgroundColor: '#0b0b0f',
    show: false,
    title: DISPLAY_NAME,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.on('resize', scheduleSaveBounds)
  mainWindow.on('move', scheduleSaveBounds)

  const rendererFileUrl = pathToFileURL(
    path.join(__dirname, '../renderer/index.html')
  ).toString()
  const navigationContext = {
    devServerUrl: process.env.ELECTRON_RENDERER_URL,
    rendererFileUrl
  }

  // Never leak the preload API to an unexpected origin: deny all new windows
  // and open only validated https links in the default browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const safe = resolveExternalOpen(url)
    if (safe) void shell.openExternal(safe)
    return { action: 'deny' }
  })

  // Block top-level navigation away from the app's own renderer. If the target
  // is a legitimate external https URL, hand it to the browser instead.
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isAllowedNavigation(url, navigationContext)) return
    event.preventDefault()
    const safe = resolveExternalOpen(url)
    if (safe) void shell.openExternal(safe)
  })

  // The app never uses <webview>; refuse to attach one.
  mainWindow.webContents.on('will-attach-webview', (event) => {
    event.preventDefault()
  })

  mainWindow.webContents.on('did-fail-load', (_e, code, description) => {
    console.error(`[renderer] failed to load (${code}): ${description}`)
  })

  mainWindow.webContents.on('render-process-gone', (_e, details) => {
    console.error(`[renderer] process gone: ${details.reason}`)
  })

  if (!process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  } else {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  }

  return mainWindow
}

export function toggleMaximize(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.isMaximized()) mainWindow.unmaximize()
  else mainWindow.maximize()
}

export function isMaximized(): boolean {
  return mainWindow?.isMaximized() ?? false
}
