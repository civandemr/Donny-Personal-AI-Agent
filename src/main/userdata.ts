import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { DONNY_DIR_NAME, performMigration, type MigrationResult } from './migration'

/**
 * Configure application paths before the app is ready.
 *
 * IMPORTANT: We intentionally pin the internal Electron app name to
 * "campusflow". macOS `safeStorage` derives its Keychain encryption key from
 * the app name, so keeping it stable lets previously stored (encrypted)
 * Brightspace feed URLs keep decrypting after the Donny rebrand. All
 * user-visible branding and the macOS bundle are "Donny".
 */
export function configureApplicationPaths(): void {
  app.setName('campusflow')
  const donnyDir = path.join(app.getPath('appData'), DONNY_DIR_NAME)
  fs.mkdirSync(donnyDir, { recursive: true })
  app.setPath('userData', donnyDir)
}

export function migrateUserDataIfNeeded(): MigrationResult {
  return performMigration(app.getPath('appData'), app.getVersion())
}
