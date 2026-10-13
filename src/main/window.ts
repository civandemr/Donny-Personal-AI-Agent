import { BrowserWindow, shell, session, screen } from 'electron'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { getWindowBounds, setWindowBounds, getPreferences, getRawPref, setRawPref } from './db/preferences'
import { DISPLAY_NAME } from './runtimeConfig'
import { isAllowedNavigation, resolveExternalOpen } from './navigation'

import { NativeWindowLayoutController } from './nativeWindowLayout'
import { IPC } from '../shared/ipc'
import { MINI_WIDTH, MINI_HEIGHT } from '../shared/windowLayout'
export { COLLAPSED_HEIGHT } from '../shared/windowLayout'

let mainWindow: BrowserWindow | null = null
let layoutController: NativeWindowLayoutController | null = null

export function getMainWindow(): BrowserWindow | null { return mainWindow }
export function isCollapsedWindow(): boolean { return layoutController?.state.layout === 'collapsed' }
export function isChatLayout(): boolean { return layoutController?.state.layout === 'chat' }
export function getWindowLayout() { return layoutController?.state ?? { layout: 'mini' as const, miniPanelOpen: false } }
export function setChatLayout(enabled: boolean): void { layoutController?.setChat(enabled) }
export function setWindowPresentation(value: 'mini' | 'workspace'): void { layoutController?.setPresentation(value) }
export function setMiniPanel(open: boolean): void { layoutController?.setPanel(open) }
export function setMiniEditor(open: boolean): void { layoutController?.setEditor(open) }
export function collapseWindow(): void { layoutController?.collapse() }
export function expandWindow(): void { layoutController?.expand() }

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

let saveTimer: ReturnType<typeof setTimeout> | null = null
function scheduleSaveBounds(): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => layoutController?.remember(), 300)
}

export function createMainWindow(): BrowserWindow {
  const prefs = getPreferences()

  mainWindow = new BrowserWindow({
    width: MINI_WIDTH,
    height: MINI_HEIGHT,
    minWidth: 1,
    minHeight: 1,
    frame: false,
    hasShadow: true,
    roundedCorners: true,
    resizable: true,
    alwaysOnTop: prefs.alwaysOnTop,
    // Transparent corners let the approved silhouette reach the native window edge.
    // Each app presentation paints its own opaque material.
    transparent: true,
    backgroundColor: '#00000000',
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

  const win = mainWindow
  layoutController = new NativeWindowLayoutController(win, {
    workspace: getWindowBounds, saveWorkspace: setWindowBounds,
    read: getRawPref, write: setRawPref
  }, (bounds) => (screen.getDisplayMatching(bounds) || screen.getPrimaryDisplay()).workArea,
  (state) => {
    win.webContents.send(IPC.windowLayoutChanged, state)
    win.webContents.send(IPC.windowCollapsedChanged, state.layout === 'collapsed')
  })
  layoutController.initialize()
  const onDisplayChange = () => layoutController?.displayChanged()
  screen.on('display-removed', onDisplayChange)
  screen.on('display-metrics-changed', onDisplayChange)
  win.on('close', () => layoutController?.remember())
  win.on('closed', () => {
    if (saveTimer) clearTimeout(saveTimer)
    screen.removeListener('display-removed', onDisplayChange)
    screen.removeListener('display-metrics-changed', onDisplayChange)
    layoutController = null
    mainWindow = null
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

export function toggleMaximize(): void { layoutController?.toggleMaximize() }

export function isMaximized(): boolean {
  return mainWindow?.isMaximized() ?? false
}
