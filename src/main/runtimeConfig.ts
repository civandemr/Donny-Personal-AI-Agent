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

export const IS_DEV: boolean = typeof __DONNY_DEV__ !== 'undefined' ? __DONNY_DEV__ : false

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
