import type { ProposalStatus } from '../../../shared/types'

/**
 * Renderer-side, status-aware presentation for Approval Cards. The card status
 * is the authoritative current state; these strings never claim execution that
 * did not happen.
 */
export interface StatusPresentation {
  label: string
  pending: boolean
  tone: ProposalStatus
  detail: string
}

const PRESENTATION: Record<ProposalStatus, StatusPresentation> = {
  pending: {
    label: 'Pending',
    pending: true,
    tone: 'pending',
    detail: 'Not applied yet — nothing changes until you approve.'
  },
  approved: {
    label: 'Approved',
    pending: false,
    tone: 'approved',
    detail: 'Approved and applied.'
  },
  rejected: {
    label: 'Rejected',
    pending: false,
    tone: 'rejected',
    detail: 'Rejected — no changes were made.'
  },
  failed: {
    label: 'Failed',
    pending: false,
    tone: 'failed',
    detail: 'This action could not be completed.'
  },
  expired: {
    label: 'Expired',
    pending: false,
    tone: 'expired',
    detail: 'Expired — no changes were made.'
  }
}

export function approvalStatusPresentation(status: ProposalStatus): StatusPresentation {
  return PRESENTATION[status] ?? PRESENTATION.pending
}
