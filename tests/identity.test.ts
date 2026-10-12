import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  parsePackageChannel,
  readPackageChannelFile,
  runIdentityGuardedStartup,
  validateBuildIdentity,
  type IdentityInput
} from '../src/main/identity'
import { CHANNEL, IS_DEV } from '../src/main/runtimeConfig'

const devPkg: IdentityInput = {
  isPackaged: true,
  runtimeChannel: 'dev',
  packageChannel: 'dev',
  hasRendererUrlOverride: false
}
const prodPkg: IdentityInput = {
  isPackaged: true,
  runtimeChannel: 'prod',
  packageChannel: 'prod',
  hasRendererUrlOverride: false
}

test('compiled runtime channel is consistent (test build = dev)', () => {
  assert.equal(CHANNEL, 'dev')
  assert.equal(IS_DEV, true)
})

test('normal dev and production packages pass', () => {
  assert.equal(validateBuildIdentity(devPkg).ok, true)
  assert.equal(validateBuildIdentity(prodPkg).ok, true)
})

test('cross-wired runtime/package channels fail closed', () => {
  const prodRuntimeInDevPkg = { ...devPkg, runtimeChannel: 'prod' as const }
  const devRuntimeInProdPkg = { ...prodPkg, runtimeChannel: 'dev' as const }
  const prodPkgMismatch = { ...prodPkg, packageChannel: 'dev' as const }

  assert.equal(validateBuildIdentity(prodRuntimeInDevPkg).ok, false)
  assert.equal(validateBuildIdentity(devRuntimeInProdPkg).ok, false)
  assert.equal(validateBuildIdentity(prodPkgMismatch).ok, false)
})

test('packaged builds reject renderer URL overrides and missing metadata', () => {
  assert.equal(
    validateBuildIdentity({ ...prodPkg, hasRendererUrlOverride: true }).ok,
    false
  )
  assert.equal(validateBuildIdentity({ ...devPkg, packageChannel: null }).ok, false)
})

test('unpackaged development is isolated; unpackaged production is refused', () => {
  assert.equal(
    validateBuildIdentity({
      isPackaged: false,
      runtimeChannel: 'dev',
      packageChannel: null,
      hasRendererUrlOverride: true
    }).ok,
    true
  )
  assert.equal(
    validateBuildIdentity({
      isPackaged: false,
      runtimeChannel: 'prod',
      packageChannel: 'prod',
      hasRendererUrlOverride: false
    }).ok,
    false
  )
  assert.equal(
    validateBuildIdentity({
      isPackaged: false,
      runtimeChannel: 'dev',
      packageChannel: 'prod',
      hasRendererUrlOverride: false
    }).ok,
    false
  )
})

test('parsePackageChannel handles valid, missing and malformed metadata', () => {
  assert.equal(parsePackageChannel('{"donnyChannel":"dev"}'), 'dev')
  assert.equal(parsePackageChannel('{"donnyChannel":"prod"}'), 'prod')
  assert.equal(parsePackageChannel('{"name":"donny"}'), null)
  assert.equal(parsePackageChannel('{"donnyChannel":"staging"}'), null)
  assert.equal(parsePackageChannel('["dev"]'), null)
  assert.equal(parsePackageChannel('not json'), null)
})

test('readPackageChannelFile reads synthetic fixtures from temp directories', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'donny-identity-'))
  try {
    const devJson = path.join(dir, 'dev-package.json')
    writeFileSync(devJson, JSON.stringify({ productName: 'Donny Dev', donnyChannel: 'dev' }))
    assert.equal(readPackageChannelFile(devJson), 'dev')

    const prodJson = path.join(dir, 'prod-package.json')
    writeFileSync(prodJson, JSON.stringify({ productName: 'Donny', donnyChannel: 'prod' }))
    assert.equal(readPackageChannelFile(prodJson), 'prod')

    const noneJson = path.join(dir, 'none-package.json')
    writeFileSync(noneJson, JSON.stringify({ productName: 'Donny' }))
    assert.equal(readPackageChannelFile(noneJson), null)

    const brokenJson = path.join(dir, 'broken-package.json')
    writeFileSync(brokenJson, '{not json')
    assert.equal(readPackageChannelFile(brokenJson), null)

    assert.equal(readPackageChannelFile(path.join(dir, 'does-not-exist.json')), null)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('guarded startup performs no side effects before identity validation', () => {
  let sideEffects = 0

  const blocked = runIdentityGuardedStartup(
    { ...devPkg, runtimeChannel: 'prod' },
    () => {
      sideEffects++
    }
  )
  assert.equal(blocked.ok, false)
  assert.equal(sideEffects, 0, 'no DB/keychain/migration work on a mismatch')

  const allowed = runIdentityGuardedStartup(devPkg, () => {
    sideEffects++
    return 'ran'
  })
  assert.equal(allowed.ok, true)
  if (allowed.ok) assert.equal(allowed.value, 'ran')
  assert.equal(sideEffects, 1)
})
