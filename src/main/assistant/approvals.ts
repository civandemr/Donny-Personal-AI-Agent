/**
 * Approval workflow seam.
 *
 * Phase 1 scaffolding ONLY: no approvals are recorded or enacted. This is the
 * intended gate for any future action that changes data or contacts a service.
 */
export type ApprovalStatus = 'pending' | 'approved' | 'rejected'

export interface ApprovalRequest {
  id: string
  title: string
  summary: string
  status: ApprovalStatus
  createdAt: string
}
