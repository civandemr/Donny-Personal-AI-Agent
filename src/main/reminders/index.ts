import { Notification, powerMonitor } from 'electron'
import type { NotificationSupport, NotificationTestResult } from '../../shared/types'
import { IPC } from '../../shared/ipc'
import { setTaskChangeListener, setTaskCreatedListener } from '../db/tasks'
import { expandWindow, getMainWindow } from '../window'
import { ReminderScheduler, type ReminderNotifier } from './scheduler'

let scheduler: ReminderScheduler | null = null
let resumeHandler: (() => void) | null = null
const activeNotifications = new Set<Notification>()

function openTask(taskId: number): void {
  const win = getMainWindow()
  if (!win) return
  expandWindow()
  if (win.isMinimized()) win.restore()
  if (!win.isVisible()) win.show()
  win.focus()
  const send = (): void => {
    if (!win.isDestroyed()) win.webContents.send(IPC.remindersOpenTask, taskId)
  }
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', send)
  else send()
}

const notifier: ReminderNotifier = {
  isSupported: () => Notification.isSupported(),
  supportsSnoozeAction: () => process.platform === 'darwin' && Notification.isSupported(),
  show(input) {
    const notification = new Notification({
      title: input.title,
      body: input.body,
      actions: input.onSnooze
        ? [{ type: 'button', text: 'Snooze 15 min' }]
        : undefined
    })
    activeNotifications.add(notification)
    const cleanup = (): void => {
      activeNotifications.delete(notification)
    }
    notification.on('click', () => {
      cleanup()
      input.onActivate()
    })
    notification.on('action', (_event, actionIndex) => {
      if (actionIndex !== 0 || !input.onSnooze) return
      cleanup()
      input.onSnooze()
    })
    notification.on('failed', (_event, error) => {
      cleanup()
      input.onFailed(error)
    })
    notification.on('close', cleanup)
    notification.show()
  }
}

export function getNotificationSupport(): NotificationSupport {
  return {
    supported: Notification.isSupported(),
    actionsSupported: process.platform === 'darwin' && Notification.isSupported(),
    platform: process.platform
  }
}

export function sendTestNotification(): Promise<NotificationTestResult> {
  if (!Notification.isSupported()) {
    return Promise.resolve({ supported: false, attempted: false })
  }
  return new Promise((resolve) => {
    let settled = false
    const notification = new Notification({
      title: 'Donny',
      body: 'This is a test notification. Reminders use the same macOS channel.'
    })
    activeNotifications.add(notification)
    let timer: ReturnType<typeof setTimeout> | undefined
    const finish = (failed?: string): void => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      activeNotifications.delete(notification)
      resolve({
        supported: true,
        attempted: true,
        ...(failed ? { failed } : {})
      })
    }
    timer = setTimeout(() => finish(), 1500)
    notification.on('failed', (_event, error) => finish(error))
    notification.on('show', () => finish())
    notification.on('click', () => finish())
    notification.on('close', () => finish())
    notification.show()
  })
}

export function startReminderScheduler(): void {
  if (scheduler) return
  scheduler = new ReminderScheduler({ notifier, openTask })
  setTaskChangeListener((task) => scheduler?.handleTaskChange(task.id))
  setTaskCreatedListener((task) => scheduler?.handleTaskCreated(task.id))
  scheduler.start()
  resumeHandler = () => scheduler?.requestReconcile('resume')
  powerMonitor.on('resume', resumeHandler)
  powerMonitor.on('unlock-screen', resumeHandler)
}

export function requestReminderReconcile(reason = 'manual'): void {
  scheduler?.requestReconcile(reason)
}

export function stopReminderScheduler(): void {
  if (resumeHandler) {
    powerMonitor.removeListener('resume', resumeHandler)
    powerMonitor.removeListener('unlock-screen', resumeHandler)
    resumeHandler = null
  }
  setTaskChangeListener(null)
  setTaskCreatedListener(null)
  scheduler?.stop()
  scheduler = null
  activeNotifications.clear()
}
