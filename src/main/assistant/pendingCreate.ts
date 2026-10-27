import type { TaskPatchFields } from '../../shared/types'
import { localDateInTimezone } from '../db/profile'
import { listTasks } from '../db/tasks'
import { getProposal, listProposals, rejectProposal, revisePendingCreateProposal } from './approvals'
import { issueProposalPermit } from './proposalPermit'
import type { DialogueOutcome, DialogueState } from './actionDialogue'

const normalized = (v: string): string => v.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ')
const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
function dayOffset(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Deliberately bounded full-message grammar. It never extracts actions from quoted/pasted prose. */
function correction(text: string, today: string, title?: string): { patch: TaskPatchFields; unclear?: string } | undefined {
  let v = text.trim().replace(/[.!?]+$/, '').replace(/^(?:donny[, ]+|please )/i, '')
    .replace(/(?:[, ]+(?:please|donny))+$/i, '').trim()
  if (/^(?:change|set|make|update)\s+(?:(?:the|its|my)\s+)?(?:title|name|category|priority|description|notes)(?:\s+(?:to|as))?$/i.test(v)) {
    return { patch: {}, unclear: 'new value' }
  }
  const scalar = /^(?:change|set|make|update)\s+(?:(?:the|its|my|this task's)\s+)?(title|name|category|priority|description|notes)\s+(?:(?:to|as)\s+)?(.+)$/i.exec(v)
  if (scalar) {
    const fields = { title: 'title', name: 'title', description: 'notes', notes: 'notes', category: 'category', priority: 'priority' } as const
    const field = fields[scalar[1].toLowerCase() as keyof typeof fields]
    const value = scalar[2].trim().replace(/^(["“'])(.*)["”']$/, '$2')
    if (field === 'title' && !value) return { patch: {}, unclear: 'nonempty title' }
    if (field === 'category' && !/^(academic|personal)$/i.test(value)) return { patch: {}, unclear: 'category (academic or personal)' }
    if (field === 'priority' && !/^(urgent|high|medium|low)$/i.test(value)) return { patch: {}, unclear: 'priority (urgent, high, medium or low)' }
    return { patch: { [field]: field === 'category' || field === 'priority' ? value.toLowerCase() : value } }
  }
  // Only literal field values above may contain quotation marks or multiline data.
  if (/["“”`\n]/.test(v) || /\b(?:every|weekly|daily|monthly|recurring)\b/i.test(v)) return undefined
  if (title) {
    const i = normalized(v).indexOf(normalized(title))
    if (i >= 0) v = normalized(v).slice(0, i) + normalized(v).slice(i + normalized(title).length)
  }
  v = v.replace(/\s+/g, ' ').replace(/\s+would be better$/i, '').trim()
  if (/^(?:the )?(?:task|card|draft)$/.test(v)) return { patch: {}, unclear: 'change' }
  v = v.replace(/^(?:actually[, ]+)?(?:make|set|change|update|move|reschedule)\s+(?:(?:the|my)\s+)?(?:(?:pending|new)\s+)?(?:(?:create\s+)?(?:task|card|draft)|it|its date|its time|the date|the time|the time of it)\s*(?:to|for|at|on)?\s*/i, '')
    .replace(/^(?:actually[, ]+|i meant\s+)/i, '')
    .replace(/^(?:to|for|on|at)\s+/i, '').trim()
  if (/^(?:personal|academic)$/i.test(v)) return { patch: { category: v.toLowerCase() as 'personal' | 'academic' } }
  const priority = /^(urgent|high|medium|low)(?: priority)?$/i.exec(v)
  if (priority) return { patch: { priority: priority[1].toLowerCase() as 'high' } }
  if (/^(?:add it to (?:the )?calendar|add it|the new task|the pending (?:task|card))$/i.test(v)) return { patch: {} }
  const patch: TaskPatchFields = {}
  const date = /\b(today|tomorrow|tmr|\d{4}-\d{2}-\d{2}|(?:next )?(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday))\b/i.exec(v)
  if (date) {
    const word = date[0].toLowerCase()
    if (/^\d/.test(word)) patch.dueDate = word
    else if (word === 'today') patch.dueDate = today
    else if (/^(tomorrow|tmr)$/.test(word)) patch.dueDate = dayOffset(today, 1)
    else {
      const dow = new Date(`${today}T12:00:00Z`).getUTCDay()
      const offset = (weekdays.indexOf(word.replace('next ', '')) - dow + 7) % 7
      patch.dueDate = dayOffset(today, offset || (word.startsWith('next ') ? 7 : 0))
    }
    v = v.replace(date[0], '').trim()
  }
  v = v.replace(/^(?:at|for|on|to)\s+/i, '').replace(/\s+(?:at|for|on)$/i, '').trim()
  const clock = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(v)
  if (clock) {
    const hour = Number(clock[1]), minute = Number(clock[2] ?? 0), meridiem = clock[3]?.toLowerCase()
    if (minute > 59 || hour > 23 || (meridiem && (hour < 1 || hour > 12))) return { patch, unclear: 'valid time' }
    if (!meridiem && hour >= 1 && hour <= 12 && !(clock[1].length === 2 && clock[2])) return { patch, unclear: 'time, including AM or PM' }
    patch.dueTime = `${String(meridiem ? hour % 12 + (meridiem === 'pm' ? 12 : 0) : hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
    v = ''
  }
  if (!v && Object.keys(patch).length) return { patch }
  return undefined
}

/** Resolve user-authored corrections against live cards, never task IDs invented by the model. */
export function resolvePendingCreateRevision(
  conversationId: number, messageId: number, text: string, state: DialogueState,
  language: 'en' | 'tr', timezone: string, now = new Date()
): DialogueOutcome | undefined {
  const all = listProposals(conversationId).filter(p => p.status === 'pending')
  const creates = all.filter(p => p.actionType === 'create_task')
  if (!creates.length || state.spaceQueue) return undefined
  const value = normalized(text).replace(/[.!?]+$/, '').replace(/(?:[, ]+(?:please|donny))+$/, '')
  const fieldValue = /^(?:change|set|make|update)\s+(?:(?:the|its|my)\s+)?(?:title|name|notes|description)\s+/i.test(value)
  if (!fieldValue && /["“”`\n]|\b(?:every|weekly|daily|monthly|recurring)\b/.test(value)) return undefined
  const named = fieldValue ? [] : all.filter(p => {
    const title = normalized(p.fields.title ?? p.before?.title ?? '')
    return title && (` ${value} `).includes(` ${title} `)
  })
  const cancel = /^(?:cancel|never mind|nevermind|forget it|stop)(?: (?:it|the (?:pending )?(?:task|card)))?$/.test(value)
  const revision = /^(?:actually\b|i meant\b|make\b|set\b|change\b|update\b|move\b|reschedule\b|add it\b|the new task$|the pending (?:task|card)$)/.test(value)
  const slot = correction(text, localDateInTimezone(timezone, now), named.length === 1 ? named[0].fields.title : undefined)
  const bareName = named.length > 0 && named.some(p => {
    const name = normalized(p.fields.title ?? p.before?.title ?? '')
    return [name, `${name} task`, `the ${name} task`].includes(value)
  })
  if (!revision && !cancel && !bareName && !slot) return undefined
  // Explicit existing-task scope bypasses draft resolution.
  if (!fieldValue && /#\s*\d+|\b(?:existing|saved|approved) task\b/.test(value)) return undefined
  const explicitDraft = !fieldValue && /\b(?:pending|draft|card|new task)\b/.test(value)
  const focused = state.proposalId ? getProposal(state.proposalId) : undefined
  if (!named.length && !explicitDraft && !cancel && focused?.status === 'approved') return undefined
  const candidates = named.length ? named : (explicitDraft ? creates : all)
  const tr = language === 'tr'
  const preserve = { taskIds: state.taskIds, proposalId: state.proposalId }
  const ask = (reply: string): DialogueOutcome => ({ state: preserve, reply })
  if (candidates.length !== 1) return ask(tr
    ? 'Birden fazla bekleyen kart var. Değiştirmek istediğin görevin adını belirt:\n' + candidates.map(p => `• ${p.fields.title ?? p.before?.title ?? p.summary}`).join('\n')
    : 'Which pending card do you want to revise? Please name the task:\n' + candidates.map(p => `• ${p.fields.title ?? p.before?.title ?? p.summary}${p.fields.dueDate ? ` (${p.fields.dueDate}${p.fields.dueTime ? ` ${p.fields.dueTime}` : ''})` : ''}`).join('\n'))
  const p = candidates[0]
  if (p.actionType !== 'create_task') return undefined
  const request = bareName ? { patch: {}, unclear: 'change' } : slot
  if (!request && !cancel) {
    // Do not redirect a clearly referenced draft into an existing-task lookup.
    if (!named.length && !/\b(?:it|its|that|this|pending|draft|card)\b/.test(value)) return undefined
    return { state: { taskIds: [], proposalId: p.id }, reply: tr
      ? 'Bekleyen görev kartı için hangi alanı değiştirmek istiyorsun? Başlık, tarih, saat veya diğer alanı açıkça belirt.'
      : `What should I change on the pending “${p.fields.title}” card? Specify its title, date, time, category, priority or description.` }
  }
  const existing = !explicitDraft && named.length ? listTasks().filter(t => normalized(t.title) === normalized(p.fields.title!)) : []
  if (existing.length) return ask(tr ? 'Yeni görev taslağını mı, mevcut görevi mi kastediyorsun? “Yeni görev” veya mevcut görevin #ID bilgisini belirt.'
    : 'Do you mean the new task draft or an existing task? Say “the new task” or give its #ID:\n' + existing.map(t => `#${t.id}: ${t.title}`).join('\n'))
  if (cancel) return { state: { taskIds: [] }, proposal: rejectProposal(p.id), reply: tr ? 'Bekleyen görev kartını iptal ettim.' : 'Cancelled the pending Create Task card.' }
  if (request!.unclear) return { state: { taskIds: [], proposalId: p.id }, reply: tr
    ? `“${p.fields.title}” bekleyen kartı için değişikliği açıkça belirt (tarih, AM/PM saat, başlık, kategori, öncelik veya açıklama).`
    : `What ${request!.unclear} should I use for the pending “${p.fields.title}” card? Specify a title, date, time with AM/PM, category, priority or description.` }
  const patch = request!.patch
  if (!Object.keys(patch).length) return { state: { taskIds: [], proposalId: p.id }, proposal: p,
    reply: tr ? 'Bekleyen kartı onayladığında görev oluşturulur.' : 'Review the pending card below. Approve it to create the task.' }
  const scope = { conversationId, actionType: 'create_task' as const, taskId: null, fields: patch,
    explicitDuplicate: false, supersedesProposalId: p.id }
  const result = revisePendingCreateProposal(conversationId, p.id, patch, issueProposalPermit(scope, messageId))
  return { state: { taskIds: [], proposalId: result.proposal.id }, ...result,
    reply: tr ? 'Bekleyen görev kartını hazırladım. Uygulamak için kartı onayla.' : 'The pending Create Task card is ready below. Approve it to create the task.' }
}
