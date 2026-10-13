import type { ApprovalProposal } from '@shared/types'

export type DonnyCoreState = 'idle' | 'thinking' | 'awaiting-approval'
export interface CoreSignals {
  streaming: boolean
  proposals: Pick<ApprovalProposal, 'status' | 'expiresAt'>[]
}

/** Presentation only. Approval authority stays in the existing Approval Card. */
export function coreStateFor(signals: CoreSignals, now = Date.now()): DonnyCoreState {
  if (signals.proposals.some((p) => p.status === 'pending' && Date.parse(p.expiresAt) > now)) {
    return 'awaiting-approval'
  }
  return signals.streaming ? 'thinking' : 'idle'
}

export const CORE_LABELS: Record<DonnyCoreState, string> = {
  idle: 'Ready when you are',
  thinking: 'Thinking',
  'awaiting-approval': 'Approval needed'
}
