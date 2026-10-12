import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { performMigration, type MigrationResult } from './migration'
import { readPackageChannelFile, type IdentityInput } from './identity'
import {
  CHANNEL,
  devIsolationViolation,
  IS_DEV,
  KEYCHAIN_APP_NAME,
  LEGACY_USER_DATA_DIR,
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
  const appData = app.getPath('appData')
  const dir = path.join(appData, USER_DATA_DIR_NAME)

  // Fail closed: any un-packaged launch must resolve to the isolated Donny Dev
  // identity. This holds even if __DONNY_DEV__ was somehow baked as production.
  const violation = devIsolationViolation({
    isPackaged: app.isPackaged,
    userDataPath: dir,
    productionUserDataPath: path.join(appData, PROD_USER_DATA_DIR),
    legacyUserDataPath: path.join(appData, LEGACY_USER_DATA_DIR),
    keychainName: KEYCHAIN_APP_NAME
  })
  if (violation) {
    throw new Error(violation)
  }

  app.setName(KEYCHAIN_APP_NAME)
  fs.mkdirSync(dir, { recursive: true })
  app.setPath('userData', dir)
}

/**
 * Gather the three identity signals for validation. Reads only package
 * metadata (a file); never the database or the credential store.
 */
export function resolveIdentityInput(): IdentityInput {
  return {
    isPackaged: app.isPackaged,
    runtimeChannel: CHANNEL,
    packageChannel: readPackageChannelFile(path.join(app.getAppPath(), 'package.json')),
    hasRendererUrlOverride: !!process.env.ELECTRON_RENDERER_URL
  }
}

export function migrateUserDataIfNeeded(): MigrationResult {
  // Never migrate on an un-packaged launch: only a packaged production build
  // may adopt legacy CampusFlow data.
  if (IS_DEV || !app.isPackaged) {
    return { migrated: false, reason: 'Development launch: production migration disabled' }
  }
  return performMigration(app.getPath('appData'), app.getVersion())
}
