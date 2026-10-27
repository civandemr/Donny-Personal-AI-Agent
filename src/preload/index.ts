import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from '../shared/ipc'
import type { DonnyAPI } from '../shared/api'
import type { ChatStreamEvent } from '../shared/types'

const api: DonnyAPI = {
  tasks: {
    list: () => ipcRenderer.invoke(IPC.tasksList),
    create: (input) => ipcRenderer.invoke(IPC.tasksCreate, input),
    update: (id, patch) => ipcRenderer.invoke(IPC.tasksUpdate, id, patch),
    remove: (id) => ipcRenderer.invoke(IPC.tasksDelete, id),
    toggle: (id, completed) => ipcRenderer.invoke(IPC.tasksToggle, id, completed)
  },
  courses: {
    list: () => ipcRenderer.invoke(IPC.coursesList),
    create: (input) => ipcRenderer.invoke(IPC.coursesCreate, input),
    update: (id, patch) => ipcRenderer.invoke(IPC.coursesUpdate, id, patch),
    remove: (id) => ipcRenderer.invoke(IPC.coursesDelete, id)
  },
  prefs: {
    get: () => ipcRenderer.invoke(IPC.prefsGet),
    set: (patch) => ipcRenderer.invoke(IPC.prefsSet, patch)
  },
  profile: {
    get: () => ipcRenderer.invoke(IPC.profileGet),
    update: (patch) => ipcRenderer.invoke(IPC.profileUpdate, patch),
    clear: () => ipcRenderer.invoke(IPC.profileClear)
  },
  reminders: {
    get: (taskId) => ipcRenderer.invoke(IPC.remindersGet, taskId),
    set: (taskId, rule) => ipcRenderer.invoke(IPC.remindersSet, taskId, rule),
    remove: (taskId) => ipcRenderer.invoke(IPC.remindersRemove, taskId),
    snooze: (taskId) => ipcRenderer.invoke(IPC.remindersSnooze, taskId),
    onOpenTask: (callback) => {
      const listener = (_e: Electron.IpcRendererEvent, taskId: number): void => callback(taskId)
      ipcRenderer.on(IPC.remindersOpenTask, listener)
      return () => ipcRenderer.removeListener(IPC.remindersOpenTask, listener)
    }
  },
  notifications: {
    getStatus: () => ipcRenderer.invoke(IPC.notificationsGetStatus),
    test: () => ipcRenderer.invoke(IPC.notificationsTest)
  },
  integrations: {
    listFeeds: () => ipcRenderer.invoke(IPC.feedsList),
    addFeed: (courseId, url) => ipcRenderer.invoke(IPC.feedsAdd, courseId, url),
    assignFeed: (id, courseId) => ipcRenderer.invoke(IPC.feedsAssign, id, courseId),
    removeFeed: (id) => ipcRenderer.invoke(IPC.feedsRemove, id),
    syncFeed: (id) => ipcRenderer.invoke(IPC.feedsSync, id),
    syncAll: () => ipcRenderer.invoke(IPC.feedsSyncAll),
    getTerm: () => ipcRenderer.invoke(IPC.termGet),
    setTerm: (term) => ipcRenderer.invoke(IPC.termSet, term),
    importFile: (courseId) => ipcRenderer.invoke(IPC.integrationsImportFile, courseId),
    cleanupPreview: () => ipcRenderer.invoke(IPC.integrationsCleanupPreview),
    cleanup: () => ipcRenderer.invoke(IPC.integrationsCleanup),
    onSynced: (callback) => {
      const listener = (): void => callback()
      ipcRenderer.on(IPC.integrationsSynced, listener)
      return () => ipcRenderer.removeListener(IPC.integrationsSynced, listener)
    }
  },
  window: {
    minimize: () => ipcRenderer.send(IPC.windowMinimize),
    toggleMaximize: () => ipcRenderer.send(IPC.windowToggleMaximize),
    hide: () => ipcRenderer.send(IPC.windowHide),
    collapse: () => ipcRenderer.send(IPC.windowCollapse),
    expand: () => ipcRenderer.send(IPC.windowExpand),
    setChatLayout: (enabled) => ipcRenderer.send(IPC.windowSetChatLayout, enabled),
    setPresentation: (value) => ipcRenderer.send(IPC.windowSetPresentation, value),
    setMiniPanel: (open) => ipcRenderer.send(IPC.windowSetMiniPanel, open),
    setMiniEditor: (open) => ipcRenderer.send(IPC.windowSetMiniEditor, open),
    onLayoutChange: (callback) => {
      const listener = (_e: Electron.IpcRendererEvent, state: import('../shared/windowLayout').NativeLayoutState): void => callback(state)
      ipcRenderer.on(IPC.windowLayoutChanged, listener)
      return () => ipcRenderer.removeListener(IPC.windowLayoutChanged, listener)
    },
    setAlwaysOnTop: (value) => ipcRenderer.invoke(IPC.windowSetAlwaysOnTop, value),
    getState: () => ipcRenderer.invoke(IPC.windowGetState),
    onCollapsedChange: (callback) => {
      const listener = (_e: Electron.IpcRendererEvent, collapsed: boolean): void =>
        callback(collapsed)
      ipcRenderer.on(IPC.windowCollapsedChanged, listener)
      return () => ipcRenderer.removeListener(IPC.windowCollapsedChanged, listener)
    }
  },
  app: {
    getInfo: () => ipcRenderer.invoke(IPC.appGetInfo),
    quit: () => ipcRenderer.send(IPC.appQuit),
    openExternal: (url) => ipcRenderer.invoke(IPC.appOpenExternal, url)
  },
  clipboard: {
    writeText: (text) => ipcRenderer.invoke(IPC.clipboardWriteText, text)
  },
  shortcuts: {
    list: () => ipcRenderer.invoke(IPC.shortcutsList),
    create: (input) => ipcRenderer.invoke(IPC.shortcutsCreate, input),
    update: (id, patch) => ipcRenderer.invoke(IPC.shortcutsUpdate, id, patch),
    remove: (id) => ipcRenderer.invoke(IPC.shortcutsDelete, id),
    reorder: (ids) => ipcRenderer.invoke(IPC.shortcutsReorder, ids),
    open: (id) => ipcRenderer.invoke(IPC.shortcutsOpen, id)
  },
  ai: {
    getConfig: () => ipcRenderer.invoke(IPC.aiGetConfig),
    setConfig: (patch) => ipcRenderer.invoke(IPC.aiSetConfig, patch),
    setApiKey: (key) => ipcRenderer.invoke(IPC.aiSetApiKey, key),
    removeApiKey: () => ipcRenderer.invoke(IPC.aiRemoveApiKey),
    testConnection: () => ipcRenderer.invoke(IPC.aiTestConnection),
    getUsage: () => ipcRenderer.invoke(IPC.aiGetUsage),
    listConversations: () => ipcRenderer.invoke(IPC.aiListConversations),
    createConversation: () => ipcRenderer.invoke(IPC.aiCreateConversation),
    getConversation: (id) => ipcRenderer.invoke(IPC.aiGetConversation, id),
    renameConversation: (id, title) => ipcRenderer.invoke(IPC.aiRenameConversation, id, title),
    deleteConversation: (id) => ipcRenderer.invoke(IPC.aiDeleteConversation, id),
    clearConversation: (id) => ipcRenderer.invoke(IPC.aiClearConversation, id),
    send: (conversationId, text) => ipcRenderer.invoke(IPC.aiSend, conversationId, text),
    cancel: (conversationId) => ipcRenderer.send(IPC.aiCancel, conversationId),
    onStream: (callback) => {
      const listener = (_e: Electron.IpcRendererEvent, event: ChatStreamEvent): void =>
        callback(event)
      ipcRenderer.on(IPC.aiStream, listener)
      return () => ipcRenderer.removeListener(IPC.aiStream, listener)
    },
    listProposals: (conversationId) => ipcRenderer.invoke(IPC.aiListProposals, conversationId),
    approveProposal: (id, edits) => ipcRenderer.invoke(IPC.aiApproveProposal, id, edits),
    rejectProposal: (id) => ipcRenderer.invoke(IPC.aiRejectProposal, id),
    editProposal: (id, fields) => ipcRenderer.invoke(IPC.aiEditProposal, id, fields)
  }
}

contextBridge.exposeInMainWorld('donny', api)
