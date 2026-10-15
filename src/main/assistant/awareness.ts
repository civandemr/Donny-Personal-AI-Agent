import { SPACE_COPY } from '../../shared/spaces'
import { CHANNEL } from '../runtimeConfig'
import * as feedDb from '../db/feeds'
import { getPreferences } from '../db/preferences'

/**
 * Application + integration awareness.
 *
 * Centralized, read-only description of what Donny can actually do, which
 * operations require approval, and the state of the (ICS-based) Brightspace
 * integration. Derived from real, implemented behavior — never a marketing
 * wish-list. Electron-free so it can be unit-tested directly.
 *
 * SECURITY: integration status never includes subscription URLs, tokens, API
 * keys, credentials or internal paths. Error strings are treated as untrusted
 * data and sanitized before they leave this module.
 */

export type Channel = 'dev' | 'prod'
export type Environment = 'development' | 'production'

function resolveChannel(override?: Channel): Channel {
  return override ?? CHANNEL
}

function environmentOf(channel: Channel): Environment {
  return channel === 'dev' ? 'development' : 'production'
}

export interface Capability {
  id: string
  area: 'tasks' | 'courses' | 'calendar' | 'integrations' | 'assistant'
  summary: string
  supported: boolean
  requiresApproval: boolean
}

/**
 * Single source of truth for capabilities. `supported`/`requiresApproval`
 * mirror where each is actually implemented (tools.ts, approvals.ts, chatFlow).
 */
const CAPABILITIES: readonly Capability[] = [
  { id: 'read_tasks', area: 'tasks', summary: 'Read your tasks — titles, due dates, times, priority, category, space and status.', supported: true, requiresApproval: false },
  { id: 'read_deadlines', area: 'calendar', summary: 'List upcoming deadlines and calendar events by date range.', supported: true, requiresApproval: false },
  { id: 'search_tasks', area: 'tasks', summary: 'Find a task by name to identify the correct one.', supported: true, requiresApproval: false },
  { id: 'list_courses', area: 'courses', summary: 'List your spaces.', supported: true, requiresApproval: false },
  { id: 'create_space', area: 'courses', summary: 'Create a Space with a name and color.', supported: true, requiresApproval: true },
  { id: 'create_task', area: 'tasks', summary: 'Create a task (title, date, optional time, priority, category, space, notes).', supported: true, requiresApproval: true },
  { id: 'update_task', area: 'tasks', summary: "Edit a task's title, due date/time, priority, category, space or notes. Assign or move an existing Academic or Personal task to a Space, one task per Approval Card.", supported: true, requiresApproval: true },
  { id: 'complete_task', area: 'tasks', summary: 'Mark a task as completed or reopen a completed task.', supported: true, requiresApproval: true },
  { id: 'approval_history', area: 'assistant', summary: 'Review the recorded history of AI action proposals and their outcomes.', supported: true, requiresApproval: false },
  { id: 'ai_usage', area: 'assistant', summary: 'Show AI usage and cost for the current month.', supported: true, requiresApproval: false },
  { id: 'brightspace_ics', area: 'integrations', summary: 'Import Brightspace calendars via a private ICS subscription URL or an .ics file, and sync them.', supported: true, requiresApproval: false },
  { id: 'multilingual', area: 'assistant', summary: 'Chat in English and Turkish.', supported: true, requiresApproval: false },

  { id: 'recurring_tasks', area: 'tasks', summary: "Recurring tasks and date-exclusion rules (e.g. \"every Friday except next Friday\").", supported: false, requiresApproval: false },
  { id: 'delete_tasks', area: 'tasks', summary: 'Deleting tasks.', supported: false, requiresApproval: false },
  { id: 'bulk_actions', area: 'tasks', summary: 'Bulk or multi-task changes in a single action.', supported: false, requiresApproval: false },
  { id: 'brightspace_oauth', area: 'integrations', summary: 'Brightspace OAuth sign-in.', supported: false, requiresApproval: false },
  { id: 'web_browsing', area: 'integrations', summary: 'Browsing the internet or arbitrary external web access.', supported: false, requiresApproval: false },
  { id: 'external_actions', area: 'assistant', summary: 'Sending emails or contacting external services on your behalf.', supported: false, requiresApproval: false },
  { id: 'approval_bypass', area: 'tasks', summary: 'Changing tasks without an Approval Card.', supported: false, requiresApproval: false }
]

export function listCapabilities(): Capability[] {
  return CAPABILITIES.map((c) => ({ ...c }))
}

export interface AppAwareness {
  app: {
    name: string
    environment: Environment
    channel: Channel
    dataNote: string
  }
  supported: string[]
  unsupported: string[]
  approvalRequired: string[]
  spaceDefaults: { color: string; behavior: string }
}

export function getAppAwareness(opts: { channel?: Channel } = {}): AppAwareness {
  const channel = resolveChannel(opts.channel)
  const appName = channel === 'dev' ? 'Donny Dev' : 'Donny'
  const dataNote =
    channel === 'dev'
      ? 'Isolated development build with a separate synthetic database and credentials; production data is never touched.'
      : 'Production build using your real local database.'
  return {
    spaceDefaults: { color: SPACE_COPY.defaultColor, behavior: `When color is omitted, a new Space uses ${SPACE_COPY.defaultColor} (indigo). The editor initially selects this color. A supplied valid hex color is preserved; invalid colors are rejected. AI creation shows the resolved color on the Approval Card before approval.` },
    app: { name: appName, environment: environmentOf(channel), channel, dataNote },
    supported: CAPABILITIES.filter((c) => c.supported).map((c) => c.summary),
    unsupported: CAPABILITIES.filter((c) => !c.supported).map((c) => c.summary),
    approvalRequired: CAPABILITIES.filter((c) => c.requiresApproval).map(
      (c) => `${c.summary} Requires user approval on an Approval Card.`
    )
  }
}

/**
 * Strip anything sensitive or untrusted from a sync error before exposing it.
 * Removes URLs, filesystem paths, long opaque tokens and control characters.
 */
export function sanitizeIntegrationError(message: unknown): string | null {
  if (typeof message !== 'string') return null
  let s = message.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!s) return null
  s = s.replace(/https?:\/\/[^\s]+/gi, '[link]')
  s = s.replace(/(?:\/Users\/|\/Volumes\/|\/private\/|\/var\/|\/tmp\/)[^\n]*/g, '[path]')
  s = s.replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[redacted]')
  if (s.length > 200) s = `${s.slice(0, 200)}…`
  return s
}

export interface IntegrationStatus {
  name: 'Brightspace'
  mechanism: 'private ICS calendar subscription'
  oauthSupported: false
  configured: boolean
  feedCount: number
  enabledFeedCount: number
  hasHomepageFallback: boolean
  lastSuccessfulSyncAt: string | null
  /** Distinct attempt timestamp is not tracked by the app. */
  lastAttemptAt: string | null
  lastAttemptTracked: boolean
  lastError: string | null
  automaticSyncEnabled: boolean
  syncDisabledInDev: boolean
  environment: Environment
}

/**
 * Read-only Brightspace integration status from trusted local state.
 * Never includes feed URLs (they are encrypted and never decrypted here).
 */
export function getIntegrationStatus(opts: { channel?: Channel } = {}): IntegrationStatus {
  const channel = resolveChannel(opts.channel)
  const feeds = feedDb.listFeeds()
  const successes = feeds
    .map((f) => f.lastSyncAt)
    .filter((v): v is string => typeof v === 'string' && v.length > 0)
    .sort()
  const errors = feeds
    .map((f) => sanitizeIntegrationError(f.lastSyncError))
    .filter((v): v is string => v !== null)
  const prefs = getPreferences()

  return {
    name: 'Brightspace',
    mechanism: 'private ICS calendar subscription',
    oauthSupported: false,
    configured: feeds.length > 0,
    feedCount: feeds.length,
    enabledFeedCount: feeds.filter((f) => f.enabled).length,
    hasHomepageFallback: !!prefs.brightspaceHomeUrl,
    lastSuccessfulSyncAt: successes.length ? successes[successes.length - 1] : null,
    lastAttemptAt: null,
    lastAttemptTracked: false,
    lastError: errors.length ? errors[errors.length - 1] : null,
    automaticSyncEnabled: channel === 'prod',
    syncDisabledInDev: channel === 'dev',
    environment: environmentOf(channel)
  }
}

/** Compact, authoritative awareness block injected into the reply-phase prompt. */
export function awarenessPrompt(opts: { channel?: Channel } = {}): string {
  const channel = resolveChannel(opts.channel)
  const dev = channel === 'dev'
  return [
    `Application awareness (authoritative, do not contradict): you are Donny${dev ? ' Dev' : ''} running in ${environmentOf(channel)} mode.`,
    `Supported application capabilities: ${JSON.stringify(getAppAwareness(opts).supported)}`,
    `Not supported: ${JSON.stringify(getAppAwareness(opts).unsupported)}. AI editing/deleting Spaces is also unsupported.`,
    getAppAwareness(opts).spaceDefaults.behavior,
    'Existing manual tasks can be assigned or moved to Spaces through the task-update Approval Card. Multiple matches require selecting one task; bulk changes are unsupported. Imported tasks are read-only.',
    'Every Space creation and task change requires the user to click Approve on an Approval Card; nothing is written without approval, and nothing is auto-approved.',
    'Brightspace uses a private ICS calendar subscription URL only (no OAuth). To connect: open Brightspace, find the calendar subscription/export option, copy the private ICS URL, then in Donny open Settings → "Brightspace calendars", paste it in the ICS feed field and click "Add & sync".',
    dev
      ? 'In Donny Dev, automatic/background Brightspace syncing is intentionally disabled; syncs run only when triggered manually ("Sync all").'
      : 'Automatic Brightspace syncing runs in the background when feeds are configured.',
    'For capability or integration-status questions, call get_capabilities or get_integration_status rather than guessing.'
  ].join('\n')
}
