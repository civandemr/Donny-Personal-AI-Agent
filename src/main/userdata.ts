import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { performMigration, type MigrationResult } from './migration'
import {
  IS_DEV,
  KEYCHAIN_APP_NAME,
  PROD_USER_DATA_DIR,
  USER_DATA_DIR_NAME
} from './runtimeConfig'

/**
 * Configure application paths before the app is ready.
 *
 * Production: pins the internal Electron name to "campusflow" so macOS
 * safeStorage can decrypt previously stored Brightspace feed URLs.
 *
 * Development: uses a fully separate identity ("donny-dev" Keychain entry,
 * "Donny Dev" data directory). It NEVER touches production data or migration.
 */
export function configureApplicationPaths(): void {
  app.setName(KEYCHAIN_APP_NAME)

  const dir = path.join(app.getPath('appData'), USER_DATA_DIR_NAME)

  // Hard safety guard: dev must never resolve to the production directory.
  if (IS_DEV) {
    const prodDir = path.join(app.getPath('appData'), PROD_USER_DATA_DIR)
    if (path.resolve(dir) === path.resolve(prodDir)) {
      throw new Error('Refusing to start: dev userData resolved to the production directory')
    }
  }

  fs.mkdirSync(dir, { recursive: true })
  app.setPath('userData', dir)
}

export function migrateUserDataIfNeeded(): MigrationResult {
  if (IS_DEV) {
    return { migrated: false, reason: 'Dev build: production migration disabled' }
  }
  return performMigration(app.getPath('appData'), app.getVersion())
}
