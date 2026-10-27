import type { TaskActionType } from '../../shared/types'

/** Main-process-only, single-use scope. Never serialized or exposed over IPC. */
export interface ProposalScope {
  conversationId: number | null
  actionType: TaskActionType
  taskId: number | null
  fields: unknown
  explicitDuplicate: boolean
  /** A draft revision permit is bound to one existing card and its patch. */
  supersedesProposalId?: string
}
export type ProposalPermit = Readonly<{ sourceMessageId: number }>
const permits = new WeakMap<ProposalPermit, string>()
function canonical(value: unknown): string {
  if (Array.isArray(value)) return JSON.stringify(value.map(canonical))
  if (value && typeof value === 'object') {
    return JSON.stringify(Object.entries(value).filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canonical(v)]))
  }
  return JSON.stringify(value) ?? 'undefined'
}
export function issueProposalPermit(scope: ProposalScope, sourceMessageId: number): ProposalPermit {
  const permit = Object.freeze({ sourceMessageId })
  permits.set(permit, canonical(scope))
  return permit
}
export function consumeProposalPermit(permit: ProposalPermit, scope: ProposalScope): void {
  const expected = permits.get(permit)
  permits.delete(permit)
  if (!expected || expected !== canonical(scope)) throw new Error('Invalid or reused proposal authorization')
}
