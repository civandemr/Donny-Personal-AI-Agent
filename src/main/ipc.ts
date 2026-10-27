import { app, clipboard, dialog, ipcMain, shell } from 'electron'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { IPC } from '../shared/ipc'
import { isTrustedIpcSender } from './navigation'
import {
  assertCompleted,
  assertScheduleConsistency,
  assertTaskId,
  validateTaskInput,
  validateTaskPatch
} from './taskInputValidation'
import type {
  CourseInput,
  CoursePatch,
  Preferences,
  ShortcutInput,
  ShortcutPatch,
  ReminderRuleInput,
  ReminderState,
  TaskInput,
  TaskPatch,
  TaskPatchFields,
  TermSettings,
  UserProfilePatch
} from '../shared/types'
import * as tasks from './db/tasks'
import * as courses from './db/courses'
import * as shortcutsDb from './db/shortcuts'
import * as reminders from './db/reminders'
import { getPreferences, getTerm, getWindowBounds, setPreferences, setTerm } from './db/preferences'
import { clearProfile, getProfile, updateProfile } from './db/profile'
import {
  collapseWindow,
  expandWindow,
  getMainWindow,
  isCollapsedWindow,
  isMaximized,
  setChatLayout,
  setWindowPresentation,
  setMiniPanel,
  setMiniEditor,
  getWindowLayout,
  toggleMaximize
} from './window'
import { isWindowPresentation } from '../shared/windowLayout'
import { refreshTrayMenu } from './tray'
import { getNotificationSupport, requestReminderReconcile, sendTestNotification } from './reminders'
import { normalizeReminderRule } from './reminders/schedule'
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
import { beginProviderUsage } from './assistant/providerUsage'
import { runConnectionTest } from './assistant/connectionTest'
import * as convos from './assistant/conversations'
import * as approvals from './assistant/approvals'
import { getUsageSummary, assertBudgetAvailable } from './assistant/usage'
import { cancelRequest, sendMessage, setChatEventListener } from './assistant/chat'
import type { AIConfigPatch } from '../shared/types'

// Expected renderer entry point, used for the trusted-sender origin check.
const rendererFileUrl = pathToFileURL(
  path.join(__dirname, '../renderer/index.html')
).toString()

const REMINDER_INPUT_KEYS = new Set(['mode', 'offsetMinutes', 'customTime', 'enabled'])

function reminderState(taskId: number): ReminderState {
  const reminder = reminders.getReminder(taskId)
  if (!reminder) return { reminder: null, schedule: null }
  return { reminder, schedule: reminders.getReminderSchedule(taskId) ?? null }
}

function validateReminderInput(raw: unknown): ReminderRuleInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Reminder input must be an object')
  }
  const input = raw as Record<string, unknown>
  for (const key of Object.keys(input)) {
    if (input[key] !== undefined && !REMINDER_INPUT_KEYS.has(key)) {
      throw new Error(`Unsupported reminder field: ${key}`)
    }
  }
  if (input.mode !== 'at_due' && input.mode !== 'before' && input.mode !== 'custom') {
    throw new Error('Invalid reminder mode')
  }
  if (input.offsetMinutes !== undefined && input.offsetMinutes !== null && typeof input.offsetMinutes !== 'number') {
    throw new Error('offsetMinutes must be a number or null')
  }
  if (input.customTime !== undefined && input.customTime !== null && typeof input.customTime !== 'string') {
    throw new Error('customTime must be a string or null')
  }
  if (input.enabled !== undefined && typeof input.enabled !== 'boolean') {
    throw new Error('enabled must be a boolean')
  }
  return normalizeReminderRule({
    mode: input.mode,
    offsetMinutes: input.offsetMinutes as number | null | undefined,
    customTime: input.customTime as string | null | undefined,
    enabled: input.enabled as boolean | undefined
  })
}

function navigationContext(): { devServerUrl?: string; rendererFileUrl: string } {
  return { devServerUrl: process.env.ELECTRON_RENDERER_URL, rendererFileUrl }
}

/**
 * Reject IPC from anything other than the app's own top-level renderer.
 * Defense-in-depth: a renderer that has been navigated to an external origin
 * must not be able to invoke privileged operations even if it somehow retains
 * access to the preload bridge. This is NOT a defense against XSS that runs
 * inside the legitimate app origin.
 */
function assertTrustedSender(event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent): void {
  const win = getMainWindow()
  const senderIsMainWindow = !!win && event.sender === win.webContents

  let frame: Electron.WebFrameMain | null = null
  let frameUrl: string | null = null
  try {
    frame = event.senderFrame
    frameUrl = frame?.url ?? null
  } catch {
    // Accessing a detached frame's URL throws; treat as untrusted.
    frame = null
    frameUrl = null
  }

  let isMainFrame = false
  try {
    isMainFrame = !!frame && frame === event.sender.mainFrame
  } catch {
    isMainFrame = false
  }

  const trusted = isTrustedIpcSender(
    { senderIsMainWindow, hasFrame: !!frame, isMainFrame, frameUrl },
    navigationContext()
  )
  if (!trusted) throw new Error('IPC rejected: untrusted sender')
}

/** ipcMain.handle with a trusted-sender guard. Guard failures reject the call. */
function handle(
  channel: string,
  listener: (event: Electron.IpcMainInvokeEvent, ...args: any[]) => unknown
): void {
  ipcMain.handle(channel, (event, ...args) => {
    assertTrustedSender(event)
    return listener(event, ...args)
  })
}

/** ipcMain.on with a trusted-sender guard. Guard failures are logged and dropped. */
function on(
  channel: string,
  listener: (event: Electron.IpcMainEvent, ...args: any[]) => void
): void {
  ipcMain.on(channel, (event, ...args) => {
    try {
      assertTrustedSender(event)
    } catch {
      console.warn(`[ipc] dropped untrusted message on ${channel}`)
      return
    }
    listener(event, ...args)
  })
}

export function registerIpc(): void {
  handle(IPC.tasksList, () => tasks.listTasks())

  handle(IPC.tasksCreate, (_e, input: TaskInput) => tasks.createTask(validateTaskInput(input)))

  handle(IPC.tasksUpdate, (_e, id: number, patch: TaskPatch) => {
    const validated = validateTaskPatch(patch)
    const current = tasks.getTask(assertTaskId(id))
    if (!current) throw new Error(`Task ${id} not found`)
    assertScheduleConsistency({
      dueDate: validated.dueDate !== undefined ? validated.dueDate : current.dueDate,
      dueTime: validated.dueTime !== undefined ? validated.dueTime : current.dueTime
    })
    return tasks.updateTask(current.id, validated)
  })

  handle(IPC.tasksDelete, (_e, id: number) => {
    tasks.deleteTask(assertTaskId(id))
  })

  handle(IPC.tasksToggle, (_e, id: number, completed: boolean) =>
    tasks.setTaskCompleted(assertTaskId(id), assertCompleted(completed))
  )

  handle(IPC.remindersGet, (_e, id: number) => reminderState(assertTaskId(id)))

  handle(IPC.remindersSet, (_e, id: number, input: unknown) => {
    const taskId = assertTaskId(id)
    const rule = validateReminderInput(input)
    if (reminders.getReminder(taskId)) reminders.updateReminder(taskId, rule)
    else reminders.createReminder(taskId, rule)
    requestReminderReconcile('reminder-set')
    return reminderState(taskId)
  })

  handle(IPC.remindersRemove, (_e, id: number) => {
    const taskId = assertTaskId(id)
    reminders.removeReminder(taskId)
    requestReminderReconcile('reminder-remove')
    return reminderState(taskId)
  })

  handle(IPC.remindersSnooze, (_e, id: number) => {
    const taskId = assertTaskId(id)
    reminders.snoozeReminder(taskId)
    requestReminderReconcile('snooze')
    return reminderState(taskId)
  })

  handle(IPC.notificationsGetStatus, () => getNotificationSupport())

  handle(IPC.notificationsTest, () => sendTestNotification())

  handle(IPC.coursesList, () => courses.listCourses())

  handle(IPC.coursesCreate, (_e, input: CourseInput) => courses.createCourse(input))

  handle(IPC.coursesUpdate, (_e, id: number, patch: CoursePatch) =>
    courses.updateCourse(id, patch)
  )

  handle(IPC.coursesDelete, (_e, id: number) => {
    courses.deleteCourse(id)
  })

  handle(IPC.prefsGet, () => ({
    prefs: getPreferences(),
    bounds: getWindowBounds()
  }))

  handle(IPC.prefsSet, (_e, patch: Partial<Preferences>) => {
    const previous = getPreferences()
    const prefs = setPreferences(patch)
    if (patch.launchAtLogin !== undefined) {
      app.setLoginItemSettings({ openAtLogin: patch.launchAtLogin })
    }
    if (
      patch.defaultReminderTime !== undefined &&
      patch.defaultReminderTime !== previous.defaultReminderTime
    ) {
      try {
        reminders.applyDefaultReminderTime()
        requestReminderReconcile('default-time-change')
      } catch (err) {
        console.warn('[reminders] failed to reschedule default reminders', err)
      }
    }
    refreshTrayMenu()
    return { prefs, bounds: getWindowBounds() }
  })

  // User profile: manual UI actions only. No AI tool can invoke these.
  handle(IPC.profileGet, () => getProfile())

  handle(IPC.profileUpdate, (_e, patch: UserProfilePatch) => updateProfile(patch))

  handle(IPC.profileClear, () => clearProfile())

  handle(IPC.feedsList, () => listFeedStates())

  handle(IPC.feedsAdd, (_e, courseId: number, url: string) => addFeed(courseId, url))

  handle(IPC.feedsAssign, (_e, id: number, courseId: number) => assignFeed(id, courseId))

  handle(IPC.feedsRemove, (_e, id: number) => removeFeed(id))

  handle(IPC.feedsSync, (_e, id: number) => syncFeedById(id))

  handle(IPC.feedsSyncAll, () => syncAllFeeds())

  handle(IPC.termGet, () => getTerm())

  handle(IPC.termSet, (_e, term: TermSettings) => setTerm(term))

  handle(IPC.integrationsImportFile, async (_e, courseId: number) => {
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

  handle(IPC.integrationsCleanupPreview, () => cleanupPreview())

  handle(IPC.integrationsCleanup, () => cleanupImported())

  setSyncedListener(() => {
    getMainWindow()?.webContents.send(IPC.integrationsSynced)
  })

  on(IPC.windowMinimize, () => {
    getMainWindow()?.minimize()
  })

  on(IPC.windowToggleMaximize, () => {
    toggleMaximize()
  })

  on(IPC.windowHide, () => {
    getMainWindow()?.hide()
  })

  on(IPC.windowCollapse, () => {
    collapseWindow()
  })

  on(IPC.windowExpand, () => {
    expandWindow()
  })

  on(IPC.windowSetChatLayout, (_e, enabled: boolean) => {
    if (typeof enabled === 'boolean') setChatLayout(enabled)
  })

  on(IPC.windowSetPresentation, (_e, value: unknown) => {
    if (isWindowPresentation(value)) setWindowPresentation(value)
  })
  on(IPC.windowSetMiniPanel, (_e, open: unknown) => {
    if (typeof open === 'boolean') setMiniPanel(open)
  })
  on(IPC.windowSetMiniEditor, (_e, open: unknown) => {
    if (typeof open === 'boolean') setMiniEditor(open)
  })

  handle(IPC.windowSetAlwaysOnTop, (_e, value: boolean) => {
    const win = getMainWindow()
    if (!win) return false
    win.setAlwaysOnTop(value)
    setPreferences({ alwaysOnTop: value })
    refreshTrayMenu()
    return value
  })

  handle(IPC.windowGetState, () => ({
    ...getWindowLayout(),
    isMaximized: isMaximized(),
    collapsed: isCollapsedWindow(),
    alwaysOnTop: getMainWindow()?.isAlwaysOnTop() ?? false
  }))

  handle(IPC.appGetInfo, () => ({
    version: app.getVersion(),
    platform: process.platform
  }))

  handle(IPC.appOpenExternal, async (_e, url: string) => {
    const trustedHosts = [getPreferences().brightspaceHomeUrl, ...getTrustedBrightspaceHosts()]
    const safeUrl = validateOpenUrl(url, trustedHosts)
    await shell.openExternal(safeUrl)
  })

  handle(IPC.clipboardWriteText, (_e, text: string) => {
    if (typeof text === 'string' && text.length > 0 && text.length <= 200_000) {
      clipboard.writeText(text)
    }
  })

  on(IPC.appQuit, () => {
    app.quit()
  })

  // ---- Assistant (Donny 2.0) ----
  handle(IPC.aiGetConfig, () => getAIConfigState())

  handle(IPC.aiSetConfig, (_e, patch: AIConfigPatch) => updateAIConfig(patch))

  handle(IPC.aiSetApiKey, (_e, key: string) => setApiKey(key))

  handle(IPC.aiRemoveApiKey, () => removeApiKey())

  handle(IPC.aiTestConnection, async () => {
    const row = getAIConfigRow()
    const apiKey = decryptApiKey(row.apiKeyEnc)
    if (!apiKey) return { ok: false, message: 'No API key configured' }
    // Connection tests are billable and must obey the same budget policy as chat.
    return runConnectionTest({
      assertBudget: assertBudgetAvailable,
      test: () => {
        const usage = beginProviderUsage(null, row.model, row)
        return testConnection({ apiKey, model: row.model, onUsage: usage.onUsage })
      }
    })
  })

  handle(IPC.aiGetUsage, () => getUsageSummary())

  handle(IPC.aiListConversations, () => convos.listConversations())

  handle(IPC.aiCreateConversation, () => convos.createConversation())

  handle(IPC.aiGetConversation, (_e, id: number) => convos.getMessages(id))

  handle(IPC.aiRenameConversation, (_e, id: number, title: string) => {
    convos.renameConversation(id, title)
    return convos.listConversations()
  })

  handle(IPC.aiDeleteConversation, (_e, id: number) => {
    cancelRequest(id)
    convos.deleteConversation(id)
    return convos.listConversations()
  })

  handle(IPC.aiClearConversation, (_e, id: number) => {
    cancelRequest(id)
    convos.clearConversation(id)
    approvals.clearProposalsForConversation(id)
  })

  handle(IPC.aiSend, (_e, conversationId: number, text: string) =>
    sendMessage(conversationId, text)
  )

  on(IPC.aiCancel, (_e, conversationId: number) => {
    cancelRequest(conversationId)
  })

  handle(IPC.aiListProposals, (_e, conversationId: number) =>
    approvals.listProposals(conversationId)
  )

  handle(IPC.aiApproveProposal, (_e, id: string, edits?: TaskPatchFields) =>
    approvals.approveProposal(id, edits)
  )

  handle(IPC.aiRejectProposal, (_e, id: string) => approvals.rejectProposal(id))

  handle(IPC.aiEditProposal, (_e, id: string, fields: TaskPatchFields) =>
    approvals.editProposal(id, fields)
  )

  setChatEventListener((event) => {
    getMainWindow()?.webContents.send(IPC.aiStream, event)
  })

  // ---- Quick Access shortcuts ----
  handle(IPC.shortcutsList, () => shortcutsDb.listShortcuts())

  handle(IPC.shortcutsCreate, (_e, input: ShortcutInput) => {
    const name = input.name.trim()
    if (!name) throw new Error('Name is required')
    const url = validateExternalUrl(input.url.trim())
    return shortcutsDb.createShortcut({ name, url })
  })

  handle(IPC.shortcutsUpdate, (_e, id: number, patch: ShortcutPatch) => {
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

  handle(IPC.shortcutsDelete, (_e, id: number) => {
    shortcutsDb.deleteShortcut(id)
    return shortcutsDb.listShortcuts()
  })

  handle(IPC.shortcutsReorder, (_e, ids: number[]) => {
    if (Array.isArray(ids)) shortcutsDb.reorderShortcuts(ids.map(Number))
    return shortcutsDb.listShortcuts()
  })

  handle(IPC.shortcutsOpen, async (_e, id: number) => {
    const shortcut = shortcutsDb.getShortcut(id)
    if (!shortcut) throw new Error('Shortcut not found')
    const resolved =
      shortcut.iconKey === 'brightspace' && !shortcut.url
        ? getPreferences().brightspaceHomeUrl
        : shortcut.url
    await shell.openExternal(validateExternalUrl(resolved))
  })
}
