export type Priority = 'urgent' | 'high' | 'medium' | 'low'

export type Category = 'academic' | 'personal'

export interface Course {
  id: number
  name: string
  code: string
  color: string
  instructor: string
  brightspaceUrl: string
  createdAt: string
}

export interface Task {
  id: number
  title: string
  notes: string
  completed: boolean
  priority: Priority
  category: Category
  courseId: number | null
  dueDate: string | null
  dueTime: string | null
  externalId: string | null
  externalSource: string | null
  externalUrl: string | null
  createdAt: string
  completedAt: string | null
}

export type ReminderMode = 'at_due' | 'before' | 'custom'
export type ReminderOffset = 5 | 15 | 30 | 60
export type ReminderDeliveryStatus = 'idle' | 'claimed' | 'attempted' | 'failed'
export type ReminderSource = 'default' | 'explicit'
export type ReminderScheduleReason =
  | 'scheduled'
  | 'disabled'
  | 'completed'
  | 'missing_due_date'
  | 'invalid_due_date'
  | 'missing_due_time'
  | 'invalid_due_time'
  | 'invalid_custom_time'

export interface ReminderRuleInput {
  mode: ReminderMode
  offsetMinutes?: number | null
  customTime?: string | null
  enabled?: boolean
}

export interface TaskReminder {
  taskId: number
  source: ReminderSource
  mode: ReminderMode
  offsetMinutes: ReminderOffset | null
  customTime: string | null
  enabled: boolean
  remindAt: string | null
  snoozedUntil: string | null
  effectiveAt: string | null
  deliveryStatus: ReminderDeliveryStatus
  deliveryFor: string | null
  attemptCount: number
  nextAttemptAt: string | null
  lastError: string | null
  missedAt: string | null
  claimedAt: string | null
  attemptedAt: string | null
  updatedAt: string
}

export interface ReminderState {
  reminder: TaskReminder | null
  schedule: { remindAt: string | null; reason: ReminderScheduleReason } | null
}

export interface NotificationSupport {
  supported: boolean
  actionsSupported: boolean
  platform: string
}

export interface NotificationTestResult {
  supported: boolean
  attempted: boolean
  failed?: string
}

export interface WindowBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface Preferences {
  alwaysOnTop: boolean
  launchAtLogin: boolean
  accent: string
  brightspaceHomeUrl: string
  remindersEnabledByDefault: boolean
  defaultReminderTime: string
}

export interface TaskInput {
  title: string
  notes?: string
  priority?: Priority
  category?: Category
  courseId?: number | null
  dueDate?: string | null
  dueTime?: string | null
}

export interface TaskPatch {
  title?: string
  notes?: string
  priority?: Priority
  category?: Category
  courseId?: number | null
  dueDate?: string | null
  dueTime?: string | null
  completed?: boolean
}

export interface CourseInput {
  name: string
  code?: string
  color?: string
  instructor?: string
  brightspaceUrl?: string
}

export interface CoursePatch {
  name?: string
  code?: string
  color?: string
  instructor?: string
  brightspaceUrl?: string
}

export interface AppInfo {
  version: string
  platform: string
}

export interface FeedState {
  id: number
  courseId: number | null
  courseName: string
  courseCode: string
  feedName: string
  enabled: boolean
  lastSyncAt: string | null
  lastSyncCount: number
  lastSyncError: string | null
  syncing: boolean
}

export interface TermSettings {
  label: string
  start: string
  end: string
}

export interface CleanupPreview {
  importedCount: number
  manualCount: number
}

export interface CleanupResult {
  deleted: number
  backupPath: string
}

export const PRIORITIES: Priority[] = ['urgent', 'high', 'medium', 'low']
export const CATEGORIES: Category[] = ['academic', 'personal']

// ---- Quick Access shortcuts ----

export interface Shortcut {
  id: number
  name: string
  url: string
  iconKey: string
  sortOrder: number
}

export interface ShortcutInput {
  name: string
  url: string
}

export interface ShortcutPatch {
  name?: string
  url?: string
}

// ---- Assistant (Donny 2.0) ----

export interface AIConfigState {
  configured: boolean
  enabled: boolean
  consent: boolean
  model: string
  maxOutputTokens: number
  monthlyBudgetUsd: number
  priceInPerMTok: number
  priceOutPerMTok: number
}

export interface AIConfigPatch {
  enabled?: boolean
  consent?: boolean
  model?: string
  maxOutputTokens?: number
  monthlyBudgetUsd?: number
  priceInPerMTok?: number
  priceOutPerMTok?: number
}

export interface Conversation {
  id: number
  title: string
  createdAt: string
  updatedAt: string
}

export type ChatRole = 'user' | 'assistant'

export interface ChatMessage {
  id: number
  conversationId: number
  role: ChatRole
  content: string
  createdAt: string
}

export interface UsageTotals {
  promptTokens: number
  completionTokens: number
  totalTokens: number
  costUsd: number
  requests: number
  unknownUsageRequests: number
}

export interface DailyUsagePoint extends UsageTotals {
  date: string
}

export interface AIUsageSummary {
  totalPromptTokens: number
  totalCompletionTokens: number
  totalCostUsd: number
  monthCostUsd: number
  month: string
  budgetUsd: number
  nearBudget: boolean
  overBudget: boolean
  /** Windowed totals, grouped by the user's local calendar day. */
  today: UsageTotals
  last7Days: UsageTotals
  last30Days: UsageTotals
  monthToDate: UsageTotals
  /** Last 30 local calendar days ascending, for the chart. */
  daily: DailyUsagePoint[]
}

export type ChatStreamEvent =
  | { requestId: string; conversationId: number; type: 'started' }
  | { requestId: string; conversationId: number; type: 'delta'; text: string }
  | { requestId: string; conversationId: number; type: 'tool'; name: string }
  | { requestId: string; conversationId: number; type: 'proposal'; proposal: ApprovalProposal; supersededProposal?: ApprovalProposal }
  | { requestId: string; conversationId: number; type: 'done'; messageId: number; content: string }
  | { requestId: string; conversationId: number; type: 'error'; message: string; reason?: 'cancelled' | 'timeout' | 'superseded' }

// ---- AI Actions & Approval System (Donny 2.1A) ----

export type TaskActionType = 'create_task' | 'update_task' | 'complete_task' | 'create_space'

export type ProposalStatus = 'pending' | 'approved' | 'rejected' | 'failed' | 'expired'

/** Fields that an AI action may propose. `null` clears an optional value. */
export interface TaskPatchFields {
  name?: string
  color?: string
  title?: string
  notes?: string
  priority?: Priority
  category?: Category
  courseId?: number | null
  dueDate?: string | null
  dueTime?: string | null
  completed?: boolean
}

/** Frozen view of a task at proposal time, used for stale-update detection. */
export interface TaskSnapshot {
  id: number
  title: string
  notes: string
  completed: boolean
  priority: Priority
  category: Category
  courseId: number | null
  dueDate: string | null
  dueTime: string | null
  externalSource: string | null
}

export interface ApprovalProposal {
  id: string
  conversationId: number | null
  actionType: TaskActionType
  status: ProposalStatus
  /** Proposed (new) values. */
  fields: TaskPatchFields
  /** Original task state for update/complete actions. */
  before: TaskSnapshot | null
  taskId: number | null
  courseLabel: string | null
  summary: string
  error: string | null
  createdAt: string
  expiresAt: string
  resolvedAt: string | null
  executedTaskId: number | null
}

export interface ApprovalResult {
  ok: boolean
  proposal: ApprovalProposal
  task?: Task
  course?: Course
  error?: string
}

// ---- User Profile (Donny 2.1 Phase 2) ----

export type PreferredLanguage = 'auto' | 'en' | 'tr'

export type TimezoneMode = 'system' | 'manual'

export interface UserProfile {
  displayName: string
  preferredLanguage: PreferredLanguage
  university: string
  timezoneMode: TimezoneMode
  manualTimezone: string | null
}

export interface UserProfilePatch {
  displayName?: string
  preferredLanguage?: PreferredLanguage
  university?: string
  timezoneMode?: TimezoneMode
  manualTimezone?: string | null
}
