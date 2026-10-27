/**
 * Renderer-side error/activity presentation. Converts known recoverable
 * failures into clear user-facing text and hides internal tool names. Raw
 * unexpected errors are passed through unchanged (the main process still logs
 * them) — credentials and private URLs are never included by the main process.
 */

export type ErrorReason = 'cancelled' | 'timeout' | 'superseded'

export function friendlyErrorMessage(message: string, reason?: ErrorReason): string {
  if (reason === 'cancelled') return 'Request stopped.'
  if (reason === 'timeout') return 'The AI service took too long to respond. Please try again.'
  if (reason === 'superseded') return 'Replaced by a newer message.'
  // A budget stop must reach the user verbatim, not as a generic provider error.
  if (/monthly AI budget/i.test(message)) return message
  if (/invalid task interpretation|action has an invalid target|unsupported interpretation|invalid interpretation|semantic|finish_reason/i.test(message)) {
    return "I couldn't tell which task you meant. Could you clarify?"
  }
  if (/HTTP|insufficient balance|rate|network|timed out|timeout|connect|provider|fetch failed|ECONN/i.test(message)) {
    return "I couldn't connect to the AI service. Please try again."
  }
  return message
}

export function friendlyApprovalError(message: string): string {
  if (/expired/i.test(message)) return 'This approval has expired. Please request the change again.'
  if (/already (been )?(executed|approved|resolved)/i.test(message)) return 'This change was already handled.'
  return message
}

const TOOL_LABELS: Record<string, string> = {
  list_tasks: 'your tasks',
  find_tasks: 'your tasks',
  get_upcoming_deadlines: 'your upcoming deadlines',
  get_tasks_by_course: 'your spaces',
  get_calendar_events: 'your calendar',
  list_courses: 'your spaces',
  get_approval_history: 'your past actions',
  get_capabilities: "Donny's capabilities",
  get_integration_status: 'your Brightspace status',
  get_user_profile: 'your profile'
}

export function toolActivityLabel(name: string): string {
  return TOOL_LABELS[name] ?? 'the information you need'
}
