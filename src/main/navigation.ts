import { validateExternalUrl } from './integrations/url'

/**
 * Electron navigation hardening helpers (pure, no Electron imports).
 *
 * The renderer holds the `window.donny` contextBridge API, so it must never be
 * navigated to an attacker-controlled origin and links must never open with a
 * dangerous scheme.
 */

export interface NavigationContext {
  /** Dev server origin (electron-vite serve); undefined in packaged builds. */
  devServerUrl?: string
  /** file:// URL of the packaged renderer entry point. */
  rendererFileUrl?: string
}

/** True only for the app's own renderer (dev server origin or bundled file). */
export function isAllowedNavigation(target: string, ctx: NavigationContext = {}): boolean {
  if (typeof target !== 'string' || target.length === 0) return false

  let parsed: URL
  try {
    parsed = new URL(target)
  } catch {
    return false
  }

  if (ctx.devServerUrl) {
    try {
      if (parsed.origin === new URL(ctx.devServerUrl).origin) return true
    } catch {
      /* ignore malformed dev URL */
    }
  }

  if (parsed.protocol === 'file:' && ctx.rendererFileUrl) {
    try {
      if (parsed.pathname === new URL(ctx.rendererFileUrl).pathname) return true
    } catch {
      /* ignore malformed renderer URL */
    }
  }

  return false
}

export interface TrustedSenderInput {
  /** The IPC sender webContents is the app's main window. */
  senderIsMainWindow: boolean
  /** A sender frame exists and its URL could be read. */
  hasFrame: boolean
  /** The sender frame is the main frame (not a subframe). */
  isMainFrame: boolean
  /** The sender frame URL, or null when unavailable. */
  frameUrl: string | null
}

/**
 * Decide whether an IPC message comes from the app's own trusted main frame.
 *
 * Fails closed: a missing/unreadable frame, a detached frame, a subframe or any
 * origin other than the exact dev-server origin / bundled renderer file is
 * rejected.
 */
export function isTrustedIpcSender(
  input: TrustedSenderInput,
  ctx: NavigationContext
): boolean {
  if (!input.senderIsMainWindow) return false
  if (!input.hasFrame) return false
  if (!input.isMainFrame) return false
  if (!input.frameUrl) return false
  return isAllowedNavigation(input.frameUrl, ctx)
}

/**
 * Validate a URL for external opening. Returns the normalized https URL, or
 * null when the scheme/host is unsafe (javascript:, file:, data:, http:,
 * credentials, localhost, private/reserved addresses, ...).
 */
export function resolveExternalOpen(raw: string): string | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 4096) return null
  try {
    return validateExternalUrl(raw)
  } catch {
    return null
  }
}
