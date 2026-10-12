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

export interface AIUsageSummary {
  totalPromptTokens: number
  totalCompletionTokens: number
  totalCostUsd: number
  monthCostUsd: number
  month: string
  budgetUsd: number
  nearBudget: boolean
  overBudget: boolean
}

export type ChatStreamEvent =
  | { requestId: string; conversationId: number; type: 'delta'; text: string }
  | { requestId: string; conversationId: number; type: 'tool'; name: string }
  | { requestId: string; conversationId: number; type: 'done'; messageId: number; content: string }
  | { requestId: string; conversationId: number; type: 'error'; message: string }
