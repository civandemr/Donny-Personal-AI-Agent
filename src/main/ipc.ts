import { app, clipboard, dialog, ipcMain, shell } from 'electron'
import { readFile } from 'node:fs/promises'
import { IPC } from '../shared/ipc'
import type {
  CourseInput,
  CoursePatch,
  Preferences,
  ShortcutInput,
  ShortcutPatch,
  TaskInput,
  TaskPatch,
  TermSettings
} from '../shared/types'
import * as tasks from './db/tasks'
import * as courses from './db/courses'
import * as shortcutsDb from './db/shortcuts'
import { getPreferences, getTerm, getWindowBounds, setPreferences, setTerm } from './db/preferences'
import {
  collapseWindow,
  expandWindow,
  getMainWindow,
  isCollapsedWindow,
  isMaximized,
  setChatLayout,
  toggleMaximize
} from './window'
import { refreshTrayMenu } from './tray'
import {
  addFeed,
  assignFeed,
  getTrustedBrightspaceHosts,
  importIcsFile,
  listFeedStates,
  removeFeed,
  setSyncedListener,
  syncAllFeeds,
  syncFeedById
} from './integrations/sync'
import { validateExternalUrl, validateOpenUrl } from './integrations/url'
import { cleanupImported, cleanupPreview } from './integrations/cleanup'
import {
  decryptApiKey,
  getAIConfigRow,
  getAIConfigState,
  removeApiKey,
  setApiKey,
  updateAIConfig
} from './assistant/aiConfig'
import { testConnection } from './assistant/deepseek'
import * as convos from './assistant/conversations'
import { getUsageSummary } from './assistant/usage'
import { cancelRequest, sendMessage, setChatEventListener } from './assistant/chat'
import type { AIConfigPatch } from '../shared/types'

export function registerIpc(): void {
  ipcMain.handle(IPC.tasksList, () => tasks.listTasks())

  ipcMain.handle(IPC.tasksCreate, (_e, input: TaskInput) => tasks.createTask(input))

  ipcMain.handle(IPC.tasksUpdate, (_e, id: number, patch: TaskPatch) =>
    tasks.updateTask(id, patch)
  )

  ipcMain.handle(IPC.tasksDelete, (_e, id: number) => {
    tasks.deleteTask(id)
  })

  ipcMain.handle(IPC.tasksToggle, (_e, id: number, completed: boolean) =>
    tasks.setTaskCompleted(id, completed)
  )

  ipcMain.handle(IPC.coursesList, () => courses.listCourses())

  ipcMain.handle(IPC.coursesCreate, (_e, input: CourseInput) => courses.createCourse(input))

  ipcMain.handle(IPC.coursesUpdate, (_e, id: number, patch: CoursePatch) =>
    courses.updateCourse(id, patch)
  )

  ipcMain.handle(IPC.coursesDelete, (_e, id: number) => {
    courses.deleteCourse(id)
  })

  ipcMain.handle(IPC.prefsGet, () => ({
    prefs: getPreferences(),
    bounds: getWindowBounds()
  }))

  ipcMain.handle(IPC.prefsSet, (_e, patch: Partial<Preferences>) => {
    const prefs = setPreferences(patch)
    if (patch.launchAtLogin !== undefined) {
      app.setLoginItemSettings({ openAtLogin: patch.launchAtLogin })
    }
    refreshTrayMenu()
    return { prefs, bounds: getWindowBounds() }
  })

  ipcMain.handle(IPC.feedsList, () => listFeedStates())

  ipcMain.handle(IPC.feedsAdd, (_e, courseId: number, url: string) => addFeed(courseId, url))

  ipcMain.handle(IPC.feedsAssign, (_e, id: number, courseId: number) => assignFeed(id, courseId))

  ipcMain.handle(IPC.feedsRemove, (_e, id: number) => removeFeed(id))

  ipcMain.handle(IPC.feedsSync, (_e, id: number) => syncFeedById(id))

  ipcMain.handle(IPC.feedsSyncAll, () => syncAllFeeds())

  ipcMain.handle(IPC.termGet, () => getTerm())

  ipcMain.handle(IPC.termSet, (_e, term: TermSettings) => setTerm(term))

  ipcMain.handle(IPC.integrationsImportFile, async (_e, courseId: number) => {
    const result = await dialog.showOpenDialog({
      title: 'Import ICS calendar file',
      properties: ['openFile'],
      filters: [{ name: 'Calendar files', extensions: ['ics'] }]
    })
    if (result.canceled || result.filePaths.length === 0) {
      return { imported: 0, canceled: true }
    }
    const raw = await readFile(result.filePaths[0], 'utf-8')
    const imported = importIcsFile(raw, courseId)
    return { imported, canceled: false }
  })

  ipcMain.handle(IPC.integrationsCleanupPreview, () => cleanupPreview())

  ipcMain.handle(IPC.integrationsCleanup, () => cleanupImported())

  setSyncedListener(() => {
    getMainWindow()?.webContents.send(IPC.integrationsSynced)
  })

  ipcMain.on(IPC.windowMinimize, () => {
    getMainWindow()?.minimize()
  })

  ipcMain.on(IPC.windowToggleMaximize, () => {
    toggleMaximize()
  })

  ipcMain.on(IPC.windowHide, () => {
    getMainWindow()?.hide()
  })

  ipcMain.on(IPC.windowCollapse, () => {
    collapseWindow()
  })

  ipcMain.on(IPC.windowExpand, () => {
    expandWindow()
  })

  ipcMain.on(IPC.windowSetChatLayout, (_e, enabled: boolean) => {
    setChatLayout(enabled)
  })

  ipcMain.handle(IPC.windowSetAlwaysOnTop, (_e, value: boolean) => {
    const win = getMainWindow()
    if (!win) return false
    win.setAlwaysOnTop(value)
    setPreferences({ alwaysOnTop: value })
    refreshTrayMenu()
    return value
  })

  ipcMain.handle(IPC.windowGetState, () => ({
    isMaximized: isMaximized(),
    collapsed: isCollapsedWindow(),
    alwaysOnTop: getMainWindow()?.isAlwaysOnTop() ?? false
  }))

  ipcMain.handle(IPC.appGetInfo, () => ({
    version: app.getVersion(),
    platform: process.platform
  }))

  ipcMain.handle(IPC.appOpenExternal, async (_e, url: string) => {
    const trustedHosts = [getPreferences().brightspaceHomeUrl, ...getTrustedBrightspaceHosts()]
    const safeUrl = validateOpenUrl(url, trustedHosts)
    await shell.openExternal(safeUrl)
  })

  ipcMain.handle(IPC.clipboardWriteText, (_e, text: string) => {
    if (typeof text === 'string' && text.length > 0 && text.length <= 200_000) {
      clipboard.writeText(text)
    }
  })

  ipcMain.on(IPC.appQuit, () => {
    app.quit()
  })

  // ---- Assistant (Donny 2.0) ----
  ipcMain.handle(IPC.aiGetConfig, () => getAIConfigState())

  ipcMain.handle(IPC.aiSetConfig, (_e, patch: AIConfigPatch) => updateAIConfig(patch))

  ipcMain.handle(IPC.aiSetApiKey, (_e, key: string) => setApiKey(key))

  ipcMain.handle(IPC.aiRemoveApiKey, () => removeApiKey())

  ipcMain.handle(IPC.aiTestConnection, async () => {
    const row = getAIConfigRow()
    const apiKey = decryptApiKey(row.apiKeyEnc)
    if (!apiKey) return { ok: false, message: 'No API key configured' }
    return testConnection({ apiKey, model: row.model })
  })

  ipcMain.handle(IPC.aiGetUsage, () => getUsageSummary())

  ipcMain.handle(IPC.aiListConversations, () => convos.listConversations())

  ipcMain.handle(IPC.aiCreateConversation, () => convos.createConversation())

  ipcMain.handle(IPC.aiGetConversation, (_e, id: number) => convos.getMessages(id))

  ipcMain.handle(IPC.aiRenameConversation, (_e, id: number, title: string) => {
    convos.renameConversation(id, title)
    return convos.listConversations()
  })

  ipcMain.handle(IPC.aiDeleteConversation, (_e, id: number) => {
    convos.deleteConversation(id)
    return convos.listConversations()
  })

  ipcMain.handle(IPC.aiClearConversation, (_e, id: number) => {
    convos.clearConversation(id)
  })

  ipcMain.handle(IPC.aiSend, (_e, conversationId: number, text: string) =>
    sendMessage(conversationId, text)
  )

  ipcMain.on(IPC.aiCancel, (_e, conversationId: number) => {
    cancelRequest(conversationId)
  })

  setChatEventListener((event) => {
    getMainWindow()?.webContents.send(IPC.aiStream, event)
  })

  // ---- Quick Access shortcuts ----
  ipcMain.handle(IPC.shortcutsList, () => shortcutsDb.listShortcuts())

  ipcMain.handle(IPC.shortcutsCreate, (_e, input: ShortcutInput) => {
    const name = input.name.trim()
    if (!name) throw new Error('Name is required')
    const url = validateExternalUrl(input.url.trim())
    return shortcutsDb.createShortcut({ name, url })
  })

  ipcMain.handle(IPC.shortcutsUpdate, (_e, id: number, patch: ShortcutPatch) => {
    const current = shortcutsDb.getShortcut(id)
    if (!current) throw new Error('Shortcut not found')
    const name = patch.name !== undefined ? patch.name.trim() : current.name
    if (!name) throw new Error('Name is required')
    let url = current.url
    let iconKey = current.iconKey
    if (patch.url !== undefined) {
      const trimmed = patch.url.trim()
      if (!trimmed && iconKey === 'brightspace') {
        url = ''
      } else {
        url = validateExternalUrl(trimmed)
        iconKey = iconKey === 'brightspace' ? '' : iconKey
      }
    }
    return shortcutsDb.updateShortcut(id, { name, url, iconKey })
  })

  ipcMain.handle(IPC.shortcutsDelete, (_e, id: number) => {
    shortcutsDb.deleteShortcut(id)
    return shortcutsDb.listShortcuts()
  })

  ipcMain.handle(IPC.shortcutsReorder, (_e, ids: number[]) => {
    if (Array.isArray(ids)) shortcutsDb.reorderShortcuts(ids.map(Number))
    return shortcutsDb.listShortcuts()
  })

  ipcMain.handle(IPC.shortcutsOpen, async (_e, id: number) => {
    const shortcut = shortcutsDb.getShortcut(id)
    if (!shortcut) throw new Error('Shortcut not found')
    const resolved =
      shortcut.iconKey === 'brightspace' && !shortcut.url
        ? getPreferences().brightspaceHomeUrl
        : shortcut.url
    await shell.openExternal(validateExternalUrl(resolved))
  })
}
