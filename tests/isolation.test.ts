import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import {
  DEV_KEYCHAIN_NAME,
  DEV_USER_DATA_DIR,
  IS_DEV,
  KEYCHAIN_APP_NAME,
  LEGACY_USER_DATA_DIR,
  PROD_KEYCHAIN_NAME,
  PROD_USER_DATA_DIR,
  USER_DATA_DIR_NAME,
  devIsolationViolation
} from '../src/main/runtimeConfig'

const APP_DATA = '/Users/test/Library/Application Support'
const prodDir = path.join(APP_DATA, PROD_USER_DATA_DIR)
const legacyDir = path.join(APP_DATA, LEGACY_USER_DATA_DIR)
const devDir = path.join(APP_DATA, DEV_USER_DATA_DIR)

const base = {
  isPackaged: false,
  userDataPath: devDir,
  productionUserDataPath: prodDir,
  legacyUserDataPath: legacyDir,
  keychainName: DEV_KEYCHAIN_NAME
}

test('dev identities are distinct from production', () => {
  assert.notEqual(DEV_USER_DATA_DIR, PROD_USER_DATA_DIR)
  assert.notEqual(DEV_KEYCHAIN_NAME, PROD_KEYCHAIN_NAME)
  assert.equal(USER_DATA_DIR_NAME, DEV_USER_DATA_DIR)
  assert.equal(KEYCHAIN_APP_NAME, DEV_KEYCHAIN_NAME)
  assert.equal(IS_DEV, true, 'test/dev builds must bake __DONNY_DEV__ = true')
})

test('un-packaged launch into production data directory fails closed', () => {
  assert.match(
    devIsolationViolation({ ...base, userDataPath: prodDir }) ?? '',
    /production data directory/
  )
})

test('un-packaged launch into legacy CampusFlow directory fails closed', () => {
  assert.match(
    devIsolationViolation({ ...base, userDataPath: legacyDir }) ?? '',
    /production data directory/
  )
})

test('un-packaged launch with production keychain fails closed', () => {
  assert.match(
    devIsolationViolation({ ...base, keychainName: PROD_KEYCHAIN_NAME }) ?? '',
    /production keychain/
  )
})

test('un-packaged launch with a trailing separator still fails closed', () => {
  assert.ok(devIsolationViolation({ ...base, userDataPath: prodDir + '/' }))
})

test('isolated Donny Dev configuration is allowed', () => {
  assert.equal(devIsolationViolation(base), null)
})

test('a packaged production build is allowed to use the production identity', () => {
  assert.equal(
    devIsolationViolation({
      ...base,
      isPackaged: true,
      userDataPath: prodDir,
      keychainName: PROD_KEYCHAIN_NAME
    }),
    null
  )
})
