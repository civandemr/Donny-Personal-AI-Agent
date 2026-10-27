import type { ApprovalProposal, Task, TaskActionType, TaskPatchFields } from '../../shared/types'
import { getDb } from '../db'
import { listCourses } from '../db/courses'
import { getTask, listTasks } from '../db/tasks'
import { createProposal, getProposal, rejectProposal, validateFields } from './approvals'
import { issueProposalPermit } from './proposalPermit'
import { hasExplicitDuplicateIntent } from './intent'
import { getEffectiveTimezone } from '../db/profile'
import { resolvePendingCreateRevision } from './pendingCreate'

export const CONTEXT_TTL_MS = 30 * 60 * 1000
export type Target = { kind: 'context' } | { kind: 'name'; value: string } |
  { kind: 'id' | 'selection'; value: number; evidence: string }
export interface Interpretation {
  kind: 'none' | 'information' | 'approval_status' | 'reference' | 'action' | 'clarify' | 'confirm' | 'unsupported_recurring'
  language: 'en' | 'tr'
  target?: Target
  actionType?: TaskActionType
  fields?: TaskPatchFields
  duplicateEvidence?: string
  /** User-authored destination; resolved to courseId in the trusted main process. */
  spaceName?: string
}
interface Clarification {
  actionType: TaskActionType
  fields: TaskPatchFields
  taskIds: number[]
  snapshots: Task[]
  explicitDuplicate: boolean
  messageId: number
  expiresAt?: string
}
/** Only continuation metadata: every queued task still requires its own proposal and approval. */
interface SpaceQueue {
  candidateIds: number[]
  snapshots: Task[]
  remainingIds: number[]
  courseId: number
  proposalId: string
  messageId: number
  expiresAt: string
}
export interface DialogueState {
  taskIds: number[]
  proposalId?: string
  clarification?: Clarification
  spaceQueue?: SpaceQueue
}
const actions = new Set(['create_task', 'update_task', 'complete_task', 'create_space'])
function object(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}
function keys(v: Record<string, unknown>, allowed: string[]): void {
  if (Object.keys(v).some(k => !allowed.includes(k))) throw new Error('Unsupported interpretation field')
}
function ids(v: unknown): v is number[] {
  return Array.isArray(v) && v.length <= 20 && v.every(id => Number.isSafeInteger(id) && id > 0)
}
function unexpired(value: unknown): boolean {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) && Date.parse(value) > Date.now()
}
function normalize(v: string): string { return v.normalize('NFKC').toLowerCase().replace(/\u0307/g, '').replace(/ı/g, 'i').trim() }
function contains(userText: string, evidence: string): boolean {
  return !!evidence.trim() && normalize(userText).includes(normalize(evidence))
}

/** The interpretation is untrusted. Validate its shape before resolving any scope. */
export function parseInterpretation(raw: unknown): Interpretation {
  if (!object(raw)) throw new Error('Invalid task interpretation')
  keys(raw, ['kind', 'language', 'target', 'actionType', 'fields', 'duplicateEvidence', 'spaceName'])
  if (!['none', 'information', 'approval_status', 'reference', 'action', 'clarify', 'confirm', 'unsupported_recurring'].includes(String(raw.kind)) ||
      !['en', 'tr'].includes(String(raw.language))) throw new Error('Invalid task interpretation')
  if (['none', 'information', 'approval_status', 'confirm', 'unsupported_recurring'].includes(String(raw.kind))) {
    if (Object.keys(raw).some(k => !['kind', 'language'].includes(k))) throw new Error('Confirmation cannot supply an action')
  }
  if (raw.kind === 'action' || raw.kind === 'clarify') {
    if (!actions.has(String(raw.actionType)) || !object(raw.fields)) throw new Error('Invalid action interpretation')
  } else if (raw.actionType !== undefined || raw.fields !== undefined || raw.duplicateEvidence !== undefined) {
    throw new Error('Read-only interpretation cannot supply an action')
  }
  if (raw.duplicateEvidence !== undefined && (typeof raw.duplicateEvidence !== 'string' || raw.duplicateEvidence.length > 200)) {
    throw new Error('Invalid duplicate evidence')
  }
  if (raw.spaceName !== undefined &&
      (typeof raw.spaceName !== 'string' || !raw.spaceName.trim() || raw.spaceName.length > 200 ||
       !['action', 'clarify'].includes(String(raw.kind)) || !['create_task', 'update_task'].includes(String(raw.actionType)))) {
    throw new Error('Invalid Space assignment')
  }
  if (raw.target !== undefined) {
    if (!object(raw.target)) throw new Error('Invalid task reference')
    const t = raw.target
    if (t.kind === 'context') keys(t, ['kind'])
    else if (t.kind === 'name') {
      keys(t, ['kind', 'value'])
      if (typeof t.value !== 'string' || !t.value.trim() || t.value.length > 200) throw new Error('Invalid task name')
    } else if (t.kind === 'id' || t.kind === 'selection') {
      keys(t, ['kind', 'value', 'evidence'])
      if (!Number.isSafeInteger(t.value) || Number(t.value) <= 0 || typeof t.evidence !== 'string') throw new Error('Invalid task id')
    } else throw new Error('Invalid task reference')
  }
  if (raw.kind === 'reference' && !raw.target) throw new Error('Missing task reference')
  if (raw.kind === 'action' || raw.kind === 'clarify') {
    if ((raw.actionType === 'create_task' || raw.actionType === 'create_space') ? raw.target !== undefined : raw.target === undefined) {
      throw new Error('Action has an invalid target')
    }
  }
  return raw as unknown as Interpretation
}

export function loadDialogue(conversationId: number): DialogueState {
  const row = getDb().prepare('SELECT state, updated_at FROM assistant_action_context WHERE conversation_id = ?')
    .get(conversationId) as { state: string; updated_at: string } | undefined
  if (!row || !Number.isFinite(Date.parse(row.updated_at)) || Date.now() - Date.parse(row.updated_at) > CONTEXT_TTL_MS) return { taskIds: [] }
  try {
    const s: unknown = JSON.parse(row.state)
    if (!object(s) || !ids(s.taskIds)) return { taskIds: [] }
    const state = s as unknown as DialogueState
    if (state.proposalId) {
      const p = getProposal(state.proposalId)
      if (p?.status === 'approved' && p.executedTaskId != null) state.taskIds = [p.executedTaskId]
      else if (p?.status === 'approved' && p.actionType === 'create_space') delete state.proposalId
      else if ((!p || p.status !== 'pending') && !state.spaceQueue) return { taskIds: [] }
    }
    // These IDs also define the displayed option order. Never compact them:
    // removing a deleted task would silently change the meaning of "second".
    if (state.clarification) {
      const c = state.clarification
      if (!actions.has(c.actionType) || !object(c.fields) || !ids(c.taskIds) || !Array.isArray(c.snapshots) ||
          typeof c.explicitDuplicate !== 'boolean' || !Number.isSafeInteger(c.messageId)) return { taskIds: [] }
    }
    if (state.clarification?.expiresAt !== undefined && !unexpired(state.clarification.expiresAt)) delete state.clarification
    if (state.spaceQueue) {
      const q = state.spaceQueue
      if (!ids(q.candidateIds) || !ids(q.remainingIds) || new Set(q.candidateIds).size !== q.candidateIds.length ||
          q.remainingIds.some(id => !q.candidateIds.includes(id)) || new Set(q.remainingIds).size !== q.remainingIds.length ||
          !Array.isArray(q.snapshots) || q.snapshots.length !== q.candidateIds.length ||
          q.snapshots.some((t, i) => !object(t) || t.id !== q.candidateIds[i]) ||
          !Number.isSafeInteger(q.courseId) || q.courseId <= 0 || typeof q.proposalId !== 'string' ||
          !Number.isSafeInteger(q.messageId) || !unexpired(q.expiresAt)) delete state.spaceQueue
    }
    return state
  } catch { return { taskIds: [] } }
}

export function saveDialogue(conversationId: number, state: DialogueState): void {
  getDb().prepare(`INSERT INTO assistant_action_context (conversation_id, state, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(conversation_id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at`)
    .run(conversationId, JSON.stringify(state), new Date().toISOString())
}

/** Cancellation consumes only this conversation's unresolved clarification. */
export function invalidateClarification(conversationId: number): void {
  const state = loadDialogue(conversationId)
  // A cancelled pending creation must not later be rediscovered as an editable draft.
  const pending = state.proposalId ? getProposal(state.proposalId) : undefined
  if (pending?.conversationId === conversationId && pending.actionType === 'create_task' && pending.status === 'pending') {
    rejectProposal(pending.id)
    delete state.proposalId
  }
  delete state.clarification
  delete state.spaceQueue
  // Do not insert state for a deleted conversation or extend its TTL.
  getDb().prepare('UPDATE assistant_action_context SET state = ? WHERE conversation_id = ?')
    .run(JSON.stringify(state), conversationId)
}

/** Only user-supplied names/ids may select a new task. Pronouns use persisted IDs. */
function resolveTarget(target: Target, text: string, state: DialogueState, allMatches = false): number[] {
  if (target.kind === 'context') return state.taskIds
  if (target.kind === 'name') {
    if (!contains(text, target.value)) throw new Error('Task name must be present in your message')
    const name = normalize(target.value)
    // A bare candidate name is a follow-up; a fully stated new request searches afresh.
    const all = state.clarification && normalize(text) === name ? state.clarification.snapshots : listTasks()
    const exact = all.filter(t => normalize(t.title) === name)
    const matches = exact.length && !allMatches ? exact : all.filter(t => normalize(t.title).includes(name))
    // Too many matches must never be truncated into a unique reference.
    return matches.length <= 20 ? matches.map(t => t.id) : []
  }
  if (!contains(text, target.evidence)) throw new Error('Task selection must be present in your message')
  if (target.kind === 'selection') {
    const words = normalize(target.evidence).split(/[^\p{L}\p{N}]+/u)
    const ordinals = ['first', 'second', 'third', 'fourth', 'fifth']
    const turkish = ['birinci', 'ikinci', 'üçüncü', 'dördüncü', 'beşinci']
    const values = new Set(words.map(w => /^\d+$/.test(w) ? Number(w) :
      w === 'ilk' ? 1 : ordinals.includes(w) ? ordinals.indexOf(w) + 1 :
      turkish.includes(w) ? turkish.indexOf(w) + 1 : 0).filter(Boolean))
    if (values.size !== 1 || !values.has(target.value)) throw new Error('Please identify the task by name or #ID')
    const options = state.clarification?.taskIds ?? state.taskIds
    return options[target.value - 1] ? [options[target.value - 1]] : []
  }
  if (!new RegExp(`(?:#\\s*|(?:task|görev|gorev|id)\\s*[:#]?\\s*)${target.value}(?!\\d)`, 'i').test(target.evidence)) {
    throw new Error('Task id must be explicit, for example #42')
  }
  return getTask(target.value) ? [target.value] : []
}

export interface DialogueOutcome {
  state: DialogueState
  reply?: string
  proposal?: ApprovalProposal
  supersededProposal?: ApprovalProposal
}
function requestTarget(taskIds: number[], tr: boolean): string {
  const list = taskIds.map((id, i) => `${i + 1}. #${id}: ${getTask(id)?.title}`).join('\n')
  return (tr ? 'Hangi görevi kastediyorsun? Görev adını veya #ID bilgisini belirt.' : 'Which task do you mean? Please specify its name or #ID.') + (list ? '\n' + list : '')
}
function pendingReply(tr: boolean): string {
  // Status-neutral: the Approval Card is the authoritative current state, so the
  // message must not assert "nothing changed yet" after the card is resolved.
  return tr ? 'Aşağıda onayına bir değişiklik hazırladım. Uygulamak için kartı onayla.' : 'I prepared a change below. Approve the card to apply it.'
}
function propose(conversationId: number, messageId: number, c: Omit<Clarification, 'messageId' | 'snapshots'>): ApprovalProposal {
  const scope = { conversationId, actionType: c.actionType, taskId: c.taskIds[0] ?? null, fields: c.fields, explicitDuplicate: c.explicitDuplicate }
  return createProposal({ ...scope, authorization: issueProposalPermit(scope, messageId) })
}

/** No task writes occur here. A permit can only create a pending Approval Card. */
export function applyInterpretation(
  conversationId: number, messageId: number, previousAssistantId: number | undefined,
  text: string, plan: Interpretation, state: DialogueState
): DialogueOutcome {
  const tr = plan.language === 'tr'
  if (plan.kind === 'confirm') {
    const c = state.clarification
    if (!c || c.messageId !== previousAssistantId) return { state: { taskIds: state.taskIds }, reply: tr ? 'Onaylanacak açık bir netleştirme yok. İstediğin değişikliği belirt.' : 'There is no active clarification to confirm. Please describe the change you want.' }
    if (c.actionType !== 'create_task' && c.actionType !== 'create_space' && c.taskIds.length !== 1) return { state, reply: requestTarget(c.taskIds, tr) }
    if (JSON.stringify(c.snapshots) !== JSON.stringify(c.taskIds.map(id => getTask(id)))) {
      return { state: { taskIds: state.taskIds }, reply: tr ? 'Görev değişti. Lütfen istediğin değişikliği yeniden belirt.' : 'The task changed since that clarification. Please describe the change again.' }
    }
    const proposal = propose(conversationId, messageId, c)
    return { state: { taskIds: c.taskIds, proposalId: proposal.id }, proposal, reply: pendingReply(tr) }
  }
  // Non-action routes cannot issue a permit, even if called outside chatFlow.
  if (plan.kind === 'none' || plan.kind === 'information' || plan.kind === 'approval_status' || plan.kind === 'unsupported_recurring') {
    return { state: { taskIds: state.taskIds } }
  }
  const revision = resolvePendingCreateRevision(conversationId, messageId, text, state, plan.language, getEffectiveTimezone())
  if (revision) return revision
  // A correction to a recorded creation cannot turn that draft into a stored
  // task. Explicit IDs, unrelated names and completion intents never inherit it.
  const draft = state.clarification
  if (draft?.actionType === 'create_task' && draft.messageId === previousAssistantId &&
      (draft.expiresAt === undefined || unexpired(draft.expiresAt)) &&
      plan.actionType === 'update_task' && plan.fields?.completed === undefined) {
    const target = plan.target
    const matchingName = target?.kind === 'name' && typeof draft.fields.title === 'string' &&
      normalize(target.value) === normalize(draft.fields.title) && contains(text, target.value)
    if (matchingName || target?.kind === 'context') {
      const existing = matchingName ? resolveTarget(target!, text, state) : []
      if (existing.length || (target?.kind === 'context' && state.taskIds.length)) {
        return { state, reply: tr
          ? 'Yeni görev taslağını mı, mevcut bir görevi mi kastediyorsun? Yeni görev de veya mevcut görevin #ID bilgisini belirt.'
          : 'Do you mean the new task draft or an existing task? Say “the new task” or give the existing task’s #ID.\n' +
            (existing.length ? existing : state.taskIds).map(id => `#${id}: ${getTask(id)?.title}`).join('\n') }
      }
      if (plan.fields?.title === undefined || normalize(plan.fields.title) === normalize(String(draft.fields.title))) {
        plan = { ...plan, actionType: 'create_task', target: undefined }
      }
    }
  }
  if (plan.actionType === 'create_space') {
    if (!plan.fields?.name) return { state: { taskIds: state.taskIds }, reply: tr ? 'Alan için hangi adı kullanmalıyım?' : 'What name should I use for the Space?' }
    const fields = validateFields('create_space', plan.fields)
    if (!contains(text, fields.name!)) throw new Error('Space name must be present in your message')
    if (plan.kind === 'clarify') return {
      state: { taskIds: state.taskIds, clarification: { actionType: 'create_space', fields, taskIds: [], snapshots: [], explicitDuplicate: false, messageId: 0 } },
      reply: tr ? `${fields.name} alanı için bir Onay Kartı hazırlayayım mı?` : `Should I prepare an Approval Card for the Space "${fields.name}" with color ${fields.color}?`
    }
    const scope = { conversationId, actionType: 'create_space' as const, taskId: null, fields, explicitDuplicate: false }
    const proposal = createProposal({ ...scope, authorization: issueProposalPermit(scope, messageId) })
    return { state: { taskIds: state.taskIds, proposalId: proposal.id }, proposal, reply: pendingReply(tr) }
  }
  let requestedFields = plan.fields
  if (plan.spaceName !== undefined) {
    if (!contains(text, plan.spaceName)) throw new Error('Space name must be present in your message')
    const name = normalize(plan.spaceName)
    const matches = listCourses().filter(c => normalize(c.name) === name || (c.code && normalize(c.code) === name))
    if (matches.length !== 1) return { state: { taskIds: state.taskIds }, reply: tr
      ? 'Hedef alanı tek bir adla eşleştiremedim. Görevi ve alanın tam adını belirt.'
      : 'I couldn’t identify one destination Space. Please specify the task and the full Space name.' }
    if (requestedFields?.courseId !== undefined && requestedFields.courseId !== matches[0].id) throw new Error('Conflicting Space assignment')
    requestedFields = { ...requestedFields, courseId: matches[0].id }
  }
  const assigningSpace = plan.actionType === 'update_task' && requestedFields?.courseId !== undefined
  const taskIds = plan.target ? resolveTarget(plan.target, text, state, assigningSpace) : []
  if (taskIds.some(id => !getTask(id))) {
    const available = (state.clarification?.taskIds ?? state.taskIds).filter(id => !!getTask(id))
    const prior = state.clarification
    return {
      state: { taskIds: available, clarification: prior ? {
        ...prior, taskIds: available, snapshots: available.map(id => getTask(id)!), messageId: 0
      } : undefined },
      reply: (tr ? 'Seçtiğin görev artık mevcut değil. ' : 'The selected task is no longer available. ') + requestTarget(available, tr)
    }
  }
  if (plan.kind === 'reference') return { state: { taskIds } }
  const actionType = plan.actionType!
  // A slot answer can refine a recorded clarification; unrelated/new targets cannot inherit it.
  const prior = state.clarification
  const sameTarget = prior && prior.messageId === previousAssistantId && prior.actionType === actionType &&
    (actionType === 'create_task'
      ? prior.taskIds.length === 0 && (plan.fields?.title === undefined ||
        normalize(plan.fields.title) === normalize(String(prior.fields.title)))
      : (taskIds.length === 1 && prior.taskIds.includes(taskIds[0])) ||
        (plan.target?.kind === 'context' && JSON.stringify(taskIds) === JSON.stringify(prior.taskIds)))
  if (sameTarget && taskIds.some(id => JSON.stringify(prior.snapshots.find(t => t.id === id)) !== JSON.stringify(getTask(id)))) {
    throw new Error(tr ? 'Görev değişti. Lütfen istediğin değişikliği yeniden belirt.' : 'The task changed since that clarification. Please describe the change again.')
  }
  const rawFields = { ...(sameTarget ? prior.fields : {}), ...requestedFields }
  const duplicateRequested = !!plan.duplicateEvidence && contains(text, plan.duplicateEvidence) &&
    hasExplicitDuplicateIntent(plan.duplicateEvidence) && hasExplicitDuplicateIntent(text)
  if (plan.duplicateEvidence && !duplicateRequested) throw new Error('Explicit duplicate intent must be present in your message')
  const explicitDuplicate = duplicateRequested || !!(sameTarget && prior.explicitDuplicate)
  if (actionType !== 'create_task' && taskIds.length !== 1) {
    const missing = !taskIds.length ? (tr
      ? 'Eşleşen mevcut bir görev bulamadım. Yeni görev eklemek için “ekle” ile adını ve tarihini belirt veya değiştirmek istediğin mevcut görevi belirt.'
      : 'I couldn’t find a matching existing task. To create one, say “add” with its name and date; otherwise identify the existing task you want to change.') : requestTarget(taskIds, tr)
    return { state: { taskIds, clarification: { actionType, fields: rawFields, taskIds, snapshots: taskIds.map(id => getTask(id)!), explicitDuplicate, messageId: 0 } }, reply: missing + (assigningSpace && taskIds.length > 1 ? (tr ? '\nGörevleri tek tek, ayrı Onay Kartlarıyla taşıyabilirim.' : '\nI can move tasks one at a time, with a separate Approval Card for each.') : '') }
  }
  if (plan.kind === 'clarify' && Object.keys(rawFields).length === 0) {
    return { state: { taskIds, clarification: { actionType, fields: {}, taskIds, snapshots: taskIds.map(id => getTask(id)!), explicitDuplicate, messageId: 0 } },
      reply: tr ? 'Görev için hangi değişikliği istiyorsun? Tarih ve saati açıkça belirt.' : 'What exact change should I prepare for this task? Please specify the date/time or other fields.' }
  }
  const fields = validateFields(actionType, rawFields)
  const task = taskIds.length ? getTask(taskIds[0]) : undefined
  if (task?.externalSource != null) throw new Error('This task is managed by Brightspace or an imported calendar and cannot be changed through AI Actions.')
  const date = fields.dueDate === undefined ? task?.dueDate : fields.dueDate
  const time = fields.dueTime === undefined ? task?.dueTime : fields.dueTime
  if (time && !date) {
    return { state: { taskIds, clarification: { actionType, fields, taskIds, snapshots: taskIds.map(id => getTask(id)!), explicitDuplicate, messageId: 0 } }, reply: tr ? 'Bu saat için hangi tarihi kullanmalıyım?' : 'Which date should I use for that time?' }
  }
  const c = { actionType, fields, taskIds, explicitDuplicate }
  if (plan.kind === 'clarify') {
    const target = task ? `#${task.id}: ${task.title}` : fields.title
    return { state: { taskIds, clarification: { ...c, snapshots: taskIds.map(id => getTask(id)!), messageId: 0 } },
      reply: tr ? `${target} için ${JSON.stringify(fields)} değişikliğini önermemi mi istiyorsun? Bu onay yalnızca bir Onay Kartı oluşturur.` : `Do you want me to propose ${JSON.stringify(fields)} for ${target}? Confirming only prepares an Approval Card.` }
  }
  const proposal = propose(conversationId, messageId, c)
  return { state: { taskIds, proposalId: proposal.id }, proposal, reply: pendingReply(tr) }
}

function isSpaceMove(c: Clarification): boolean {
  return c.actionType === 'update_task' && Number.isSafeInteger(c.fields.courseId) &&
    Number(c.fields.courseId) > 0 && Object.keys(c.fields).every(k => k === 'courseId')
}

type FollowupSelection = { kind: 'id' | 'ordinal'; value: number } | { kind: 'both' | 'next' | 'ambiguous' | 'cancel' }
/** Full-message controls only. Quoted/pasted text and free-form model output cannot select a task. */
function followupSelection(text: string): FollowupSelection | undefined {
  const v = normalize(text).replace(/[.!?,]+$/g, '').replace(/^donny[, ]+/, '')
    .replace(/^please /, '').replace(/ please$/, '').trim()
  if (/^(?:cancel|never mind|nevermind|forget it|stop|iptal|vazgeç)$/.test(v)) return { kind: 'cancel' }
  const id = /^(?:(?:use|task|görev)\s+)?#?\s*(\d+)$/.exec(v)
  if (id && Number.isSafeInteger(Number(id[1]))) return { kind: 'id', value: Number(id[1]) }
  const ordinal = /^(?:(?:move|use) )?(?:the )?(first|second|third|fourth|fifth|birinci|ikinci)(?: one| task)?$/.exec(v)
  if (ordinal) return { kind: 'ordinal', value: ({ first: 1, second: 2, third: 3, fourth: 4, fifth: 5, birinci: 1, ikinci: 2 })[ordinal[1]]! }
  if (/^(?:both|both of them|both tasks|ikisi|ikisini)$/.test(v)) return { kind: 'both' }
  if (/^(?:next|next one|the next one|continue|the remaining task|sıradaki)$/.test(v)) return { kind: 'next' }
  if (/^(?:that one|this one|it|them|either|one|not sure|the first or second one)$/.test(v)) return { kind: 'ambiguous' }
  return undefined
}

function selectionExpired(tr: boolean): DialogueOutcome {
  return { state: { taskIds: [] }, reply: tr
    ? 'Etkin bir görev seçimi yok. Görevleri ve hedef alanı yeniden belirt.'
    : 'There is no active task selection. Please restate the tasks and destination Space.' }
}

function assertRecordedTasks(taskIds: number[], snapshots: Task[]): void {
  for (const id of taskIds) {
    const task = getTask(id)
    if (!task) throw new Error(`Task #${id} is no longer available. Please restate the tasks and destination Space.`)
    if (task.externalSource != null) throw new Error('This task is managed by Brightspace or an imported calendar and cannot be changed through AI Actions.')
    if (JSON.stringify(task) !== JSON.stringify(snapshots.find(t => t.id === id))) {
      throw new Error('The task changed since that clarification. Please describe the change again.')
    }
  }
}

/** Resolve only against stored options; this prepares at most ONE card and never executes a task write. */
export function resolveActionFollowup(
  conversationId: number, messageId: number, previousAssistantId: number | undefined,
  text: string, state: DialogueState, language: 'en' | 'tr'
): DialogueOutcome | undefined {
  let selection = followupSelection(text)
  const c = state.clarification
  const q = state.spaceQueue
  // A bare confirmation of several options is still ambiguous, never permission to choose one.
  if (!selection && (c?.taskIds.length ?? 0) > 1 && /^(?:yes|i confirm|confirm|evet)$/i.test(text.trim())) selection = { kind: 'ambiguous' }
  if (!selection) return undefined
  const tr = language === 'tr'
  if (selection.kind === 'cancel') {
    let proposal: ApprovalProposal | undefined
    if (q) {
      const pending = getProposal(q.proposalId)
      if (pending?.conversationId === conversationId && pending.status === 'pending') proposal = rejectProposal(pending.id)
    }
    return { state: { taskIds: [] }, proposal, reply: tr ? 'Görev seçimini ve kalan taşımaları iptal ettim.' : 'Cancelled the task selection and remaining moves.' }
  }
  const active = q ?? c
  if (!active || active.messageId !== previousAssistantId || (active.expiresAt !== undefined && !unexpired(active.expiresAt))) return selectionExpired(tr)
  const candidates = q?.candidateIds ?? c!.taskIds
  if (!candidates.length) return selectionExpired(tr)
  const snapshots = q?.snapshots ?? c!.snapshots
  const ask = (): DialogueOutcome => ({ state, reply: requestTarget(candidates, tr) })
  if (selection.kind === 'ambiguous') return ask()
  if (selection.kind === 'both' && candidates.length !== 2) return ask()
  let selected = selection.kind === 'id' ? [selection.value]
    : selection.kind === 'ordinal' ? [candidates[selection.value - 1]]
      : selection.kind === 'both' ? [...candidates] : []
  if (selected.some(id => !candidates.includes(id))) return ask()

  if (q) {
    const current = getProposal(q.proposalId)
    if (!current || current.conversationId !== conversationId || current.actionType !== 'update_task' ||
        current.fields.courseId !== q.courseId || current.taskId == null || !candidates.includes(current.taskId)) return selectionExpired(tr)
    if (current.status === 'pending') return { state, reply: tr
      ? `Önce #${current.taskId} görevinin Onay Kartını onayla veya reddet. Kalan görevler için henüz değişiklik yapmadım.`
      : `Please approve or reject the existing Approval Card for #${current.taskId} first. No remaining tasks have been changed.` }
    if (current.status !== 'approved') return { state: { taskIds: [] }, reply: tr
      ? 'Önceki kart uygulanmadı. Kalan taşımaları durdurdum; yeni bir istek belirt.'
      : 'The previous card was not applied. I stopped the remaining moves; please make a new request.' }
    selected = selection.kind === 'next' ? q.remainingIds.slice(0, 1) : selected.filter(id => q.remainingIds.includes(id))
    if (!selected.length) return { state, reply: tr
      ? 'O görev zaten işlendi. Kalan görev için “sıradaki” de.'
      : 'That task was already handled. Say “next” to prepare the remaining task’s Approval Card.' }
    assertRecordedTasks(selected, snapshots)
    const nextId = selected[0]
    // Revalidate destination existence and task state before issuing a new, single-use permit.
    validateFields('update_task', { courseId: q.courseId })
    const proposal = propose(conversationId, messageId, { actionType: 'update_task', taskIds: [nextId], fields: { courseId: q.courseId }, explicitDuplicate: false })
    const remainingIds = q.remainingIds.filter(id => id !== nextId)
    return {
      state: { taskIds: [nextId], proposalId: proposal.id, spaceQueue: remainingIds.length ? { ...q, remainingIds, proposalId: proposal.id } : undefined },
      proposal, reply: sequenceReply(proposal, remainingIds, tr)
    }
  }
  if (selection.kind === 'next') return ask()
  if (selected.length > 1 && !isSpaceMove(c!)) return { state, reply: requestTarget(candidates, tr) + (tr ? '\nBir defada tek bir görev seç.' : '\nPlease select one task at a time.') }
  assertRecordedTasks(selected, snapshots)
  if (selected.length === 1) {
    // Reuse all existing task-update validation, schedule checks, snapshots and proposal permits.
    return applyInterpretation(conversationId, messageId, previousAssistantId, text,
      { kind: 'action', language, actionType: c!.actionType, target: { kind: 'context' }, fields: {} },
      { ...state, taskIds: selected })
  }
  const courseId = c!.fields.courseId!
  validateFields('update_task', { courseId })
  const proposal = propose(conversationId, messageId, { actionType: 'update_task', taskIds: [selected[0]], fields: { courseId }, explicitDuplicate: false })
  const remainingIds = selected.slice(1)
  return {
    state: { taskIds: [selected[0]], proposalId: proposal.id, spaceQueue: {
      candidateIds: [...candidates], snapshots: [...snapshots], remainingIds, courseId,
      proposalId: proposal.id, messageId: 0, expiresAt: c!.expiresAt ?? new Date(Date.now() + CONTEXT_TTL_MS).toISOString()
    } },
    proposal, reply: sequenceReply(proposal, remainingIds, tr)
  }
}

function sequenceReply(proposal: ApprovalProposal, remainingIds: number[], tr: boolean): string {
  const rest = remainingIds.map(id => `#${id}`).join(', ')
  return tr
    ? `#${proposal.taskId} görevini ${proposal.courseLabel} alanına taşımak için bir Onay Kartı hazırladım.${rest ? ` Önce bu kartı onayla; sonra ${rest} için ayrı bir kart hazırlamamı istiyorsan “sıradaki” de.` : ' Uygulamak için kartı onayla.'}`
    : `I prepared one Approval Card to move #${proposal.taskId} to ${proposal.courseLabel}.${rest ? ` Approve this card first, then say “next” for a separate card for ${rest}.` : ' Approve the card to apply it.'}`
}
