import fs from 'node:fs'

/**
 * Build-channel identity invariant.
 *
 * Three independent signals must agree before the app touches data:
 *  1. Package metadata  — `donnyChannel` injected by electron-builder
 *                         (`extraMetadata`) into the packaged package.json.
 *  2. Runtime channel   — `__DONNY_CHANNEL__` baked into the bundle at build.
 *  3. Packaging state   — whether the app is actually inside a bundle.
 *
 * This catches cross-wired builds such as "production runtime packaged with the
 * Donny Dev builder config". Fails closed, is Electron-free and unit-testable.
 */

export type BuildChannel = 'dev' | 'prod'

export interface IdentityInput {
  isPackaged: boolean
  /** Channel compiled into the running bundle (`__DONNY_CHANNEL__`). */
  runtimeChannel: BuildChannel
  /** Channel recorded in the packaged package.json metadata, or null. */
  packageChannel: BuildChannel | null
  /** Whether ELECTRON_RENDERER_URL is set in the environment. */
  hasRendererUrlOverride: boolean
}

export type IdentityResult = { ok: true } | { ok: false; reason: string }

function isChannel(value: unknown): value is BuildChannel {
  return value === 'dev' || value === 'prod'
}

/** Parse the `donnyChannel` field from package.json text. */
export function parsePackageChannel(json: string): BuildChannel | null {
  try {
    const parsed: unknown = JSON.parse(json)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const value = (parsed as Record<string, unknown>).donnyChannel
      return isChannel(value) ? value : null
    }
  } catch {
    /* ignore malformed metadata */
  }
  return null
}

/** Read the `donnyChannel` field from a package.json path (any failure -> null). */
export function readPackageChannelFile(packageJsonPath: string): BuildChannel | null {
  try {
    return parsePackageChannel(fs.readFileSync(packageJsonPath, 'utf8'))
  } catch {
    return null
  }
}

export function validateBuildIdentity(input: IdentityInput): IdentityResult {
  if (input.isPackaged) {
    if (input.hasRendererUrlOverride) {
      return {
        ok: false,
        reason: 'A packaged build was started with ELECTRON_RENDERER_URL set. Renderer overrides are only allowed for unpackaged development.'
      }
    }
    if (input.packageChannel === null) {
      return {
        ok: false,
        reason: 'This package is missing its build-channel metadata and cannot be trusted.'
      }
    }
    if (input.packageChannel !== input.runtimeChannel) {
      return {
        ok: false,
        reason: `Build-channel mismatch: the package is "${input.packageChannel}" but its runtime is "${input.runtimeChannel}". This build was packaged with the wrong configuration.`
      }
    }
    return { ok: true }
  }

  // Unpackaged: only an isolated development runtime may run outside a bundle.
  if (input.runtimeChannel !== 'dev') {
    return {
      ok: false,
      reason: 'An unpackaged launch must use the development runtime; production builds may only run from a signed package.'
    }
  }
  if (input.packageChannel !== null && input.packageChannel !== 'dev') {
    return {
      ok: false,
      reason: 'An unpackaged launch found non-development build metadata.'
    }
  }
  return { ok: true }
}

/**
 * Run side-effectful startup only after the identity invariant holds.
 * Guarantees no database/keychain/migration work happens on a mismatch.
 */
export function runIdentityGuardedStartup<T>(
  input: IdentityInput,
  start: () => T
): { ok: true; value: T } | { ok: false; reason: string } {
  const result = validateBuildIdentity(input)
  if (!result.ok) return result
  return { ok: true, value: start() }
}
