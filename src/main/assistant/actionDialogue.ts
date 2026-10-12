import type { ApprovalProposal, Task, TaskActionType, TaskPatchFields } from '../../shared/types'
import { getDb } from '../db'
import { getTask, listTasks } from '../db/tasks'
import { createProposal, getProposal, validateFields } from './approvals'
import { issueProposalPermit } from './proposalPermit'
import { hasExplicitDuplicateIntent } from './intent'

export const CONTEXT_TTL_MS = 30 * 60 * 1000
export type Target = { kind: 'context' } | { kind: 'name'; value: string } |
  { kind: 'id' | 'selection'; value: number; evidence: string }
export interface Interpretation {
  kind: 'none' | 'information' | 'reference' | 'action' | 'clarify' | 'confirm' | 'unsupported_recurring'
  language: 'en' | 'tr'
  target?: Target
  actionType?: TaskActionType
  fields?: TaskPatchFields
  duplicateEvidence?: string
}
interface Clarification {
  actionType: TaskActionType
  fields: TaskPatchFields
  taskIds: number[]
  snapshots: Task[]
  explicitDuplicate: boolean
  messageId: number
}
export interface DialogueState {
  taskIds: number[]
  proposalId?: string
  clarification?: Clarification
}
const actions = new Set(['create_task', 'update_task', 'complete_task'])
function object(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}
function keys(v: Record<string, unknown>, allowed: string[]): void {
  if (Object.keys(v).some(k => !allowed.includes(k))) throw new Error('Unsupported interpretation field')
}
function ids(v: unknown): v is number[] {
  return Array.isArray(v) && v.length <= 20 && v.every(id => Number.isSafeInteger(id) && id > 0)
}
function normalize(v: string): string { return v.normalize('NFKC').toLowerCase().replace(/\u0307/g, '').replace(/ı/g, 'i').trim() }
function contains(userText: string, evidence: string): boolean {
  return !!evidence.trim() && normalize(userText).includes(normalize(evidence))
}

/** The interpretation is untrusted. Validate its shape before resolving any scope. */
export function parseInterpretation(raw: unknown): Interpretation {
  if (!object(raw)) throw new Error('Invalid task interpretation')
  keys(raw, ['kind', 'language', 'target', 'actionType', 'fields', 'duplicateEvidence'])
  if (!['none', 'information', 'reference', 'action', 'clarify', 'confirm', 'unsupported_recurring'].includes(String(raw.kind)) ||
      !['en', 'tr'].includes(String(raw.language))) throw new Error('Invalid task interpretation')
  if (['none', 'information', 'confirm', 'unsupported_recurring'].includes(String(raw.kind))) {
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
    if (raw.actionType === 'create_task' ? raw.target !== undefined : raw.target === undefined) {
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
      else if (!p || p.status !== 'pending') return { taskIds: [] }
    }
    // These IDs also define the displayed option order. Never compact them:
    // removing a deleted task would silently change the meaning of "second".
    if (state.clarification) {
      const c = state.clarification
      if (!actions.has(c.actionType) || !object(c.fields) || !ids(c.taskIds) || !Array.isArray(c.snapshots) ||
          typeof c.explicitDuplicate !== 'boolean' || !Number.isSafeInteger(c.messageId)) return { taskIds: [] }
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
  delete state.clarification
  // Do not insert state for a deleted conversation or extend its TTL.
  getDb().prepare('UPDATE assistant_action_context SET state = ? WHERE conversation_id = ?')
    .run(JSON.stringify(state), conversationId)
}

/** Only user-supplied names/ids may select a new task. Pronouns use persisted IDs. */
function resolveTarget(target: Target, text: string, state: DialogueState): number[] {
  if (target.kind === 'context') return state.taskIds
  if (target.kind === 'name') {
    if (!contains(text, target.value)) throw new Error('Task name must be present in your message')
    const name = normalize(target.value)
    const all = listTasks()
    const exact = all.filter(t => normalize(t.title) === name)
    const matches = exact.length ? exact : all.filter(t => normalize(t.title).includes(name))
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
    if (c.actionType !== 'create_task' && c.taskIds.length !== 1) return { state: { ...state, clarification: undefined }, reply: requestTarget(c.taskIds, tr) }
    if (JSON.stringify(c.snapshots) !== JSON.stringify(c.taskIds.map(id => getTask(id)))) {
      return { state: { taskIds: state.taskIds }, reply: tr ? 'Görev değişti. Lütfen istediğin değişikliği yeniden belirt.' : 'The task changed since that clarification. Please describe the change again.' }
    }
    const proposal = propose(conversationId, messageId, c)
    return { state: { taskIds: c.taskIds, proposalId: proposal.id }, proposal, reply: pendingReply(tr) }
  }
  // Non-action routes cannot issue a permit, even if called outside chatFlow.
  if (plan.kind === 'none' || plan.kind === 'information' || plan.kind === 'unsupported_recurring') {
    return { state: { taskIds: state.taskIds } }
  }
  const taskIds = plan.target ? resolveTarget(plan.target, text, state) : []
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
      ? prior.taskIds.length === 0 && (plan.fields?.title === undefined || plan.fields.title === prior.fields.title)
      : taskIds.length === 1 && prior.taskIds.includes(taskIds[0]))
  if (sameTarget && taskIds.some(id => JSON.stringify(prior.snapshots.find(t => t.id === id)) !== JSON.stringify(getTask(id)))) {
    throw new Error(tr ? 'Görev değişti. Lütfen istediğin değişikliği yeniden belirt.' : 'The task changed since that clarification. Please describe the change again.')
  }
  const rawFields = { ...(sameTarget ? prior.fields : {}), ...plan.fields }
  const duplicateRequested = !!plan.duplicateEvidence && contains(text, plan.duplicateEvidence) &&
    hasExplicitDuplicateIntent(plan.duplicateEvidence) && hasExplicitDuplicateIntent(text)
  if (plan.duplicateEvidence && !duplicateRequested) throw new Error('Explicit duplicate intent must be present in your message')
  const explicitDuplicate = duplicateRequested || !!(sameTarget && prior.explicitDuplicate)
  if (actionType !== 'create_task' && taskIds.length !== 1) {
    return { state: { taskIds, clarification: { actionType, fields: rawFields, taskIds, snapshots: taskIds.map(id => getTask(id)!), explicitDuplicate, messageId: 0 } }, reply: requestTarget(taskIds, tr) }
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
