import { app, BrowserWindow, dialog } from 'electron'
import { initDatabase } from './db'
import { registerIpc } from './ipc'
import { createMainWindow, getMainWindow, applyContentSecurityPolicy } from './window'
import { createTray, destroyTray } from './tray'
import { startReminderScheduler, stopReminderScheduler } from './reminders'
import { startSyncScheduler, stopSyncScheduler } from './integrations/sync'
import {
  configureApplicationPaths,
  migrateUserDataIfNeeded,
  resolveIdentityInput
} from './userdata'
import { runIdentityGuardedStartup } from './identity'
import { DISPLAY_NAME, IS_DEV } from './runtimeConfig'

let isQuitting = false

// Pin the Keychain identity and move user data to the Donny directory
// (must run before the single-instance lock and before app is ready).
configureApplicationPaths()

const gotLock = app.requestSingleInstanceLock()

if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const win = getMainWindow()
    if (win) {
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    }
  })

  app.whenReady().then(() => {
    // Validate the build-channel invariant before ANY migration or database
    // access. A mismatch aborts without touching production or dev data.
    let identityFailure: string | null = null
    try {
      const result = runIdentityGuardedStartup(resolveIdentityInput(), () => {
        const migration = migrateUserDataIfNeeded()
        console.log(`[migration] ${migration.reason}`)
      })
      if (!result.ok) identityFailure = result.reason
    } catch (err) {
      dialog.showErrorBox(
        DISPLAY_NAME,
        'Could not migrate your existing Donny data.\n\n' +
          'Your original data is untouched at ~/Library/Application Support/campusflow.\n\n' +
          (err instanceof Error ? err.message : '')
      )
      app.quit()
      return
    }

    if (identityFailure) {
      dialog.showErrorBox(
        DISPLAY_NAME,
        'Donny cannot start because its build identity is inconsistent.\n\n' +
          `${identityFailure}\n\n` +
          'No data or credentials were read or modified.'
      )
      app.quit()
      return
    }

    initDatabase(app.getPath('userData'))

    if (!process.env.ELECTRON_RENDERER_URL) {
      applyContentSecurityPolicy()
    }

    registerIpc()
    createMainWindow()
    createTray()
    startReminderScheduler()
    // External (Brightspace) synchronization is disabled by default in dev.
    if (!IS_DEV) startSyncScheduler()

    app.on('activate', () => {
      const win = getMainWindow()
      if (win) {
        if (win.isMinimized()) win.restore()
        win.show()
        win.focus()
      }
    })
  })

  app.on('before-quit', () => {
    isQuitting = true
  })

  app.on('window-all-closed', () => {
    // Keep running in the menu bar; the user quits via the tray or Cmd+Q.
  })

  app.on('will-quit', () => {
    stopReminderScheduler()
    stopSyncScheduler()
    destroyTray()
  })

  // Prevent the window from actually closing; hide to tray instead.
  app.on('browser-window-created', (_e, window: BrowserWindow) => {
    window.on('close', (event) => {
      if (!isQuitting) {
        event.preventDefault()
        window.hide()
      }
    })
  })
}
