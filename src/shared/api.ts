import type {
  AIConfigPatch,
  AIConfigState,
  AIUsageSummary,
  AppInfo,
  ApprovalProposal,
  ApprovalResult,
  ChatMessage,
  ChatStreamEvent,
  CleanupPreview,
  CleanupResult,
  Conversation,
  Course,
  CourseInput,
  CoursePatch,
  FeedState,
  NotificationSupport,
  NotificationTestResult,
  Preferences,
  Shortcut,
  ShortcutInput,
  ShortcutPatch,
  ReminderRuleInput,
  ReminderState,
  Task,
  TaskInput,
  TaskPatch,
  TaskPatchFields,
  TermSettings,
  UserProfile,
  UserProfilePatch,
  WindowBounds
} from './types'

import type { NativeLayoutState } from './windowLayout'

export interface WindowState extends NativeLayoutState {
  isMaximized: boolean
  alwaysOnTop: boolean
  collapsed: boolean
}

export interface PrefsState {
  prefs: Preferences
  bounds: WindowBounds | null
}

export interface DonnyAPI {
  tasks: {
    list(): Promise<Task[]>
    create(input: TaskInput): Promise<Task>
    update(id: number, patch: TaskPatch): Promise<Task>
    remove(id: number): Promise<void>
    toggle(id: number, completed: boolean): Promise<Task>
  }
  courses: {
    list(): Promise<Course[]>
    create(input: CourseInput): Promise<Course>
    update(id: number, patch: CoursePatch): Promise<Course>
    remove(id: number): Promise<void>
  }
  prefs: {
    get(): Promise<PrefsState>
    set(patch: Partial<Preferences>): Promise<PrefsState>
  }
  profile: {
    get(): Promise<UserProfile>
    update(patch: UserProfilePatch): Promise<UserProfile>
    clear(): Promise<UserProfile>
  }
  reminders: {
    get(taskId: number): Promise<ReminderState>
    set(taskId: number, rule: ReminderRuleInput): Promise<ReminderState>
    remove(taskId: number): Promise<ReminderState>
    snooze(taskId: number): Promise<ReminderState>
    onOpenTask(callback: (taskId: number) => void): () => void
  }
  notifications: {
    getStatus(): Promise<NotificationSupport>
    test(): Promise<NotificationTestResult>
  }
  integrations: {
    listFeeds(): Promise<FeedState[]>
    addFeed(courseId: number, url: string): Promise<FeedState[]>
    assignFeed(id: number, courseId: number): Promise<FeedState[]>
    removeFeed(id: number): Promise<FeedState[]>
    syncFeed(id: number): Promise<FeedState[]>
    syncAll(): Promise<FeedState[]>
    getTerm(): Promise<TermSettings>
    setTerm(term: TermSettings): Promise<TermSettings>
    importFile(courseId: number): Promise<{ imported: number; canceled: boolean }>
    cleanupPreview(): Promise<CleanupPreview>
    cleanup(): Promise<CleanupResult>
    onSynced(callback: () => void): () => void
  }
  window: {
    minimize(): void
    toggleMaximize(): void
    hide(): void
    collapse(): void
    expand(): void
    setChatLayout(enabled: boolean): void
    setPresentation(value: 'mini' | 'workspace'): void
    setMiniPanel(open: boolean): void
    setMiniEditor(open: boolean): void
    onLayoutChange(callback: (state: NativeLayoutState) => void): () => void
    setAlwaysOnTop(value: boolean): Promise<boolean>
    getState(): Promise<WindowState>
    onCollapsedChange(callback: (collapsed: boolean) => void): () => void
  }
  app: {
    getInfo(): Promise<AppInfo>
    quit(): void
    openExternal(url: string): Promise<void>
  }
  clipboard: {
    writeText(text: string): Promise<void>
  }
  shortcuts: {
    list(): Promise<Shortcut[]>
    create(input: ShortcutInput): Promise<Shortcut>
    update(id: number, patch: ShortcutPatch): Promise<Shortcut>
    remove(id: number): Promise<Shortcut[]>
    reorder(ids: number[]): Promise<Shortcut[]>
    open(id: number): Promise<void>
  }
  ai: {
    getConfig(): Promise<AIConfigState>
    setConfig(patch: AIConfigPatch): Promise<AIConfigState>
    setApiKey(key: string): Promise<AIConfigState>
    removeApiKey(): Promise<AIConfigState>
    testConnection(): Promise<{ ok: boolean; message: string }>
    getUsage(): Promise<AIUsageSummary>
    listConversations(): Promise<Conversation[]>
    createConversation(): Promise<Conversation>
    getConversation(id: number): Promise<ChatMessage[]>
    renameConversation(id: number, title: string): Promise<Conversation[]>
    deleteConversation(id: number): Promise<Conversation[]>
    clearConversation(id: number): Promise<void>
    send(conversationId: number, text: string): Promise<{ requestId: string }>
    cancel(conversationId: number): void
    onStream(callback: (event: ChatStreamEvent) => void): () => void
    listProposals(conversationId: number): Promise<ApprovalProposal[]>
    approveProposal(id: string, edits?: TaskPatchFields): Promise<ApprovalResult>
    rejectProposal(id: string): Promise<ApprovalProposal>
    editProposal(id: string, fields: TaskPatchFields): Promise<ApprovalProposal>
  }
}
