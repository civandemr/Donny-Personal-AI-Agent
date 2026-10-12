import path from 'node:path'

/**
 * Runtime channel configuration.
 *
 * `__DONNY_DEV__` is baked in at build time. Dev builds are completely
 * isolated from production:
 *  - separate userData directory ("Donny Dev")
 *  - separate Keychain/safeStorage identity ("donny-dev")
 *  - production data migration is disabled
 *  - external sync is disabled by default
 */

const RAW_DEV: boolean = typeof __DONNY_DEV__ !== 'undefined' ? __DONNY_DEV__ : false

/** Compiled build channel. The single source of truth for runtime identity. */
export const CHANNEL: 'dev' | 'prod' =
  typeof __DONNY_CHANNEL__ !== 'undefined' ? __DONNY_CHANNEL__ : RAW_DEV ? 'dev' : 'prod'

export const IS_DEV: boolean = CHANNEL === 'dev'

// safeStorage / macOS Keychain identity (MUST differ from production).
export const PROD_KEYCHAIN_NAME = 'campusflow'
export const DEV_KEYCHAIN_NAME = 'donny-dev'
export const KEYCHAIN_APP_NAME = IS_DEV ? DEV_KEYCHAIN_NAME : PROD_KEYCHAIN_NAME

// userData folder names under ~/Library/Application Support/
export const PROD_USER_DATA_DIR = 'Donny'
export const DEV_USER_DATA_DIR = 'Donny Dev'
export const USER_DATA_DIR_NAME = IS_DEV ? DEV_USER_DATA_DIR : PROD_USER_DATA_DIR

// Display name (window title, menu, UI).
export const DISPLAY_NAME = IS_DEV ? 'Donny Dev' : 'Donny'

// Legacy production data directory (CampusFlow). Development must never read
// or write it.
export const LEGACY_USER_DATA_DIR = 'campusflow'

export interface IsolationCheck {
  /** True once Electron is packaged and running from an .app bundle. */
  isPackaged: boolean
  /** Resolved userData directory the app is about to use. */
  userDataPath: string
  /** Resolved production userData directory. */
  productionUserDataPath: string
  /** Resolved legacy (CampusFlow) userData directory. */
  legacyUserDataPath: string
  /** safeStorage / Keychain identity the app is about to use. */
  keychainName: string
}

/**
 * Fail-closed guard for development launches.
 *
 * A packaged build may use the production identity. Any un-packaged launch
 * (electron-vite serve, preview, or a build launched directly) must resolve to
 * the isolated Donny Dev identity and may never point at the production or
 * legacy CampusFlow data directories.
 *
 * Returns a human-readable reason when isolation is violated, otherwise null.
 * Pure and Electron-free so it can be unit-tested directly.
 */
export function devIsolationViolation(check: IsolationCheck): string | null {
  if (check.isPackaged) return null

  const userData = path.resolve(check.userDataPath)
  const prod = path.resolve(check.productionUserDataPath)
  const legacy = path.resolve(check.legacyUserDataPath)

  if (userData === prod || userData === legacy) {
    return 'Refusing to start: an un-packaged launch resolved to a production data directory'
  }
  if (check.keychainName === PROD_KEYCHAIN_NAME) {
    return 'Refusing to start: an un-packaged launch resolved to the production keychain identity'
  }
  return null
}
