import { getDb } from '../db'
import type { ChatMessage, ChatRole, Conversation } from '../../shared/types'

interface ConversationRow {
  id: number
  title: string
  created_at: string
  updated_at: string
}
interface MessageRow {
  id: number
  conversation_id: number
  role: string
  content: string
  created_at: string
}

function mapConversation(r: ConversationRow): Conversation {
  return { id: r.id, title: r.title, createdAt: r.created_at, updatedAt: r.updated_at }
}

export function listConversations(): Conversation[] {
  const rows = getDb()
    .prepare('SELECT * FROM conversations ORDER BY updated_at DESC, id DESC')
    .all() as unknown as ConversationRow[]
  return rows.map(mapConversation)
}

export function createConversation(title = 'New conversation'): Conversation {
  const now = new Date().toISOString()
  const result = getDb()
    .prepare('INSERT INTO conversations (title, created_at, updated_at) VALUES (?, ?, ?)')
    .run(title, now, now)
  return getConversation(Number(result.lastInsertRowid))!
}

export function getConversation(id: number): Conversation | undefined {
  const row = getDb()
    .prepare('SELECT * FROM conversations WHERE id = ?')
    .get(id) as unknown as ConversationRow | undefined
  return row ? mapConversation(row) : undefined
}

export function renameConversation(id: number, title: string): void {
  const clean = title.trim().slice(0, 120) || 'Untitled'
  getDb()
    .prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?')
    .run(clean, new Date().toISOString(), id)
}

export function deleteConversation(id: number): void {
  const db = getDb()
  // Transactionally invalidate the conversation's AI-action proposals so no
  // pending approval survives deletion as an executable orphan. Messages are
  // removed by the ON DELETE CASCADE foreign key. Tasks are never touched.
  db.exec('BEGIN IMMEDIATE;')
  try {
    db.prepare('DELETE FROM approvals WHERE conversation_id = ?').run(id)
    db.prepare('DELETE FROM conversations WHERE id = ?').run(id)
    db.exec('COMMIT;')
  } catch (err) {
    db.exec('ROLLBACK;')
    throw err
  }
}

export function clearConversation(id: number): void {
  getDb().prepare('DELETE FROM assistant_action_context WHERE conversation_id = ?').run(id)
  getDb().prepare('DELETE FROM messages WHERE conversation_id = ?').run(id)
  getDb()
    .prepare('UPDATE conversations SET updated_at = ? WHERE id = ?')
    .run(new Date().toISOString(), id)
}

export function getMessages(conversationId: number): ChatMessage[] {
  const rows = getDb()
    .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id ASC')
    .all(conversationId) as unknown as MessageRow[]
  return rows.map((r) => ({
    id: r.id,
    conversationId: r.conversation_id,
    role: (r.role === 'assistant' ? 'assistant' : 'user') as ChatRole,
    content: r.content,
    createdAt: r.created_at
  }))
}

export function addMessage(
  conversationId: number,
  role: ChatRole,
  content: string
): ChatMessage {
  const now = new Date().toISOString()
  const result = getDb()
    .prepare(
      'INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?, ?, ?, ?)'
    )
    .run(conversationId, role, content, now)
  getDb()
    .prepare('UPDATE conversations SET updated_at = ? WHERE id = ?')
    .run(now, conversationId)
  return {
    id: Number(result.lastInsertRowid),
    conversationId,
    role,
    content,
    createdAt: now
  }
}

export function setConversationTitleIfDefault(id: number, title: string): void {
  const convo = getConversation(id)
  if (convo && convo.title === 'New conversation') {
    renameConversation(id, title)
  }
}
