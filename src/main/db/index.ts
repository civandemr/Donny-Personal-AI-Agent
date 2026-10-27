import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import { IS_DEV } from '../runtimeConfig'

let db: DatabaseSync | null = null

/**
 * Detach imported tasks whose feed no longer exists. This repairs pre-existing
 * orphans (a task with `feed_id` pointing at a deleted feed) without deleting
 * any user data: the task keeps its title/notes/dates and becomes an ordinary,
 * editable manual task.
 */
export const ORPHAN_DETACH_MIGRATION = `
  UPDATE tasks
  SET external_source = NULL, external_id = NULL, external_url = NULL, feed_id = NULL, recurrence_id = NULL
  WHERE feed_id IS NOT NULL AND feed_id NOT IN (SELECT id FROM feeds);
  `

const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    applied_at TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE IF NOT EXISTS courses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    code TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '#818cf8',
    instructor TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    completed INTEGER NOT NULL DEFAULT 0,
    priority TEXT NOT NULL DEFAULT 'medium',
    category TEXT NOT NULL DEFAULT 'personal',
    course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL,
    due_date TEXT,
    created_at TEXT NOT NULL,
    completed_at TEXT
  );
  `,
  `
  CREATE INDEX IF NOT EXISTS idx_tasks_due_date ON tasks(due_date);
  CREATE INDEX IF NOT EXISTS idx_tasks_course_id ON tasks(course_id);
  `,
  `
  CREATE TABLE IF NOT EXISTS preferences (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  `
  ALTER TABLE tasks ADD COLUMN due_time TEXT;
  `,
  `
  ALTER TABLE tasks ADD COLUMN external_id TEXT;
  ALTER TABLE tasks ADD COLUMN external_source TEXT;
  ALTER TABLE tasks ADD COLUMN external_url TEXT;
  CREATE INDEX IF NOT EXISTS idx_tasks_external ON tasks(external_source, external_id);
  CREATE TABLE IF NOT EXISTS integrations (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    source_label TEXT NOT NULL DEFAULT '',
    feed_url_enc TEXT NOT NULL DEFAULT '',
    connected_at TEXT,
    last_sync_at TEXT,
    last_sync_error TEXT,
    last_sync_count INTEGER NOT NULL DEFAULT 0
  );
  INSERT OR IGNORE INTO integrations (id, source_label, feed_url_enc, last_sync_count) VALUES (1, '', '', 0);
  `,
  `
  ALTER TABLE integrations ADD COLUMN feed_name TEXT NOT NULL DEFAULT '';
  `,
  `
  CREATE TABLE IF NOT EXISTS feeds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    course_id INTEGER REFERENCES courses(id) ON DELETE CASCADE,
    url_enc TEXT NOT NULL DEFAULT '',
    feed_name TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    last_sync_at TEXT,
    last_sync_error TEXT,
    last_sync_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_feeds_course ON feeds(course_id);
  ALTER TABLE tasks ADD COLUMN feed_id INTEGER;
  ALTER TABLE tasks ADD COLUMN recurrence_id TEXT;
  CREATE INDEX IF NOT EXISTS idx_tasks_feed ON tasks(feed_id, external_id, recurrence_id);
  INSERT INTO feeds (course_id, url_enc, feed_name, enabled, created_at)
    SELECT NULL, feed_url_enc, COALESCE(NULLIF(feed_name, ''), 'Brightspace calendar'), 1, COALESCE(connected_at, '2026-01-01T00:00:00.000Z')
    FROM integrations WHERE id = 1 AND feed_url_enc IS NOT NULL AND feed_url_enc <> '';
  UPDATE integrations SET feed_url_enc = '', feed_name = '', last_sync_at = NULL, last_sync_error = NULL, last_sync_count = 0 WHERE id = 1;
  `,
  `
  ALTER TABLE courses ADD COLUMN brightspace_url TEXT NOT NULL DEFAULT '';
  `,
  `
  CREATE TABLE IF NOT EXISTS ai_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    api_key_enc TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL DEFAULT 'deepseek-flash',
    enabled INTEGER NOT NULL DEFAULT 0,
    consent INTEGER NOT NULL DEFAULT 0,
    max_output_tokens INTEGER NOT NULL DEFAULT 1024,
    monthly_budget_usd REAL NOT NULL DEFAULT 0,
    price_in_per_mtok REAL NOT NULL DEFAULT 0.28,
    price_out_per_mtok REAL NOT NULL DEFAULT 1.10,
    updated_at TEXT NOT NULL
  );
  INSERT OR IGNORE INTO ai_config (id, updated_at) VALUES (1, '2026-01-01T00:00:00.000Z');
  CREATE TABLE IF NOT EXISTS conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL DEFAULT 'New conversation',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id);
  CREATE TABLE IF NOT EXISTS ai_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER,
    model TEXT NOT NULL DEFAULT '',
    prompt_tokens INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    cost_usd REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_ai_usage_created ON ai_usage(created_at);
  `,
  `
  CREATE TABLE IF NOT EXISTS shortcuts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    url TEXT NOT NULL DEFAULT '',
    icon_key TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  INSERT INTO shortcuts (name, url, icon_key, sort_order, created_at) VALUES
    ('Brightspace', '', 'brightspace', 0, '2026-01-01T00:00:00.000Z'),
    ('GitHub', 'https://github.com/', 'github', 1, '2026-01-01T00:00:00.000Z');
  `,
  `
  CREATE TABLE IF NOT EXISTS approvals (
    id TEXT PRIMARY KEY,
    conversation_id INTEGER,
    action_type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    fields TEXT NOT NULL DEFAULT '{}',
    before TEXT,
    task_id INTEGER,
    summary TEXT NOT NULL DEFAULT '',
    error TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    resolved_at TEXT,
    executed_task_id INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_approvals_conversation ON approvals(conversation_id);
  CREATE INDEX IF NOT EXISTS idx_approvals_status ON approvals(status);
  `,
  `
  ALTER TABLE ai_usage ADD COLUMN local_date TEXT;
  ALTER TABLE ai_usage ADD COLUMN request_key TEXT;
  CREATE INDEX IF NOT EXISTS idx_ai_usage_local_date ON ai_usage(local_date);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_usage_request_key ON ai_usage(request_key);
  `,
  `
  CREATE TABLE assistant_action_context (
    conversation_id INTEGER PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,
    state TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  `,
  `
  ALTER TABLE approvals ADD COLUMN explicit_duplicate INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE ai_usage ADD COLUMN prompt_tokens_known INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE ai_usage ADD COLUMN completion_tokens_known INTEGER NOT NULL DEFAULT 1;
  `,
  `
  CREATE TABLE IF NOT EXISTS user_profile (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    display_name TEXT NOT NULL DEFAULT '',
    preferred_language TEXT NOT NULL DEFAULT 'auto',
    university TEXT NOT NULL DEFAULT '',
    timezone_mode TEXT NOT NULL DEFAULT 'system',
    manual_timezone TEXT,
    updated_at TEXT NOT NULL
  );
  INSERT OR IGNORE INTO user_profile (id, updated_at) VALUES (1, '2026-01-01T00:00:00.000Z');
  `,
  ORPHAN_DETACH_MIGRATION,
  `
  CREATE TABLE IF NOT EXISTS task_reminders (
    task_id INTEGER PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
    mode TEXT NOT NULL CHECK (mode IN ('at_due', 'before', 'custom')),
    offset_minutes INTEGER CHECK (offset_minutes IS NULL OR offset_minutes IN (5, 15, 30, 60)),
    custom_time TEXT,
    enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    remind_at TEXT,
    snoozed_until TEXT,
    delivery_status TEXT NOT NULL DEFAULT 'idle' CHECK (delivery_status IN ('idle', 'claimed', 'attempted', 'failed')),
    delivery_for TEXT,
    claimed_at TEXT,
    attempted_at TEXT,
    updated_at TEXT NOT NULL,
    CHECK (
      (mode = 'at_due' AND offset_minutes IS NULL AND custom_time IS NULL) OR
      (mode = 'before' AND offset_minutes IN (5, 15, 30, 60) AND custom_time IS NULL) OR
      (mode = 'custom' AND offset_minutes IS NULL AND custom_time IS NOT NULL)
    )
  );
  CREATE INDEX IF NOT EXISTS idx_task_reminders_due ON task_reminders(remind_at);
  `,
  `
  ALTER TABLE task_reminders ADD COLUMN attempt_count INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE task_reminders ADD COLUMN next_attempt_at TEXT;
  ALTER TABLE task_reminders ADD COLUMN last_error TEXT;
  `,
  `
  ALTER TABLE task_reminders ADD COLUMN missed_at TEXT;
  `,
  `
  ALTER TABLE task_reminders ADD COLUMN source TEXT NOT NULL DEFAULT 'explicit';
  `
]

const SEED_COURSES: { name: string; code: string; color: string }[] = [
  { name: 'Information Systems Senior Project', code: 'CS 485', color: '#818cf8' },
  { name: 'Introduction to Machine Learning', code: 'CS 436', color: '#38bdf8' },
  { name: 'Software Engineering Project Management', code: 'CS 402', color: '#34d399' },
  { name: 'Independent Study', code: 'CS 397', color: '#fbbf24' },
  { name: 'Music Cultures: Western Classical', code: 'MUS 110', color: '#fb7185' }
]

function migrate(database: DatabaseSync): void {
  database.exec('PRAGMA foreign_keys = ON;')
  const applied = new Set<number>()
  try {
    const rows = database.prepare('SELECT version FROM schema_migrations').all() as unknown as {
      version: number
    }[]
    for (const row of rows) applied.add(row.version)
  } catch {
    database.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);')
  }

  const insertMigration = database.prepare(
    'INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)'
  )

  for (let i = 0; i < MIGRATIONS.length; i++) {
    const version = i + 1
    if (applied.has(version)) continue
    database.exec('BEGIN;')
    try {
      database.exec(MIGRATIONS[i])
      insertMigration.run(version, new Date().toISOString())
      database.exec('COMMIT;')
    } catch (err) {
      database.exec('ROLLBACK;')
      throw err
    }
  }
}

function seedCourses(database: DatabaseSync): void {
  const count = database.prepare('SELECT COUNT(*) AS n FROM courses').get() as unknown as {
    n: number
  }
  if (count.n > 0) return

  const insert = database.prepare(
    'INSERT INTO courses (name, code, color, instructor, created_at) VALUES (?, ?, ?, ?, ?)'
  )
  const now = new Date().toISOString()
  database.exec('BEGIN;')
  try {
    for (const course of SEED_COURSES) {
      insert.run(course.name, course.code, course.color, '', now)
    }
    database.exec('COMMIT;')
  } catch (err) {
    database.exec('ROLLBACK;')
    throw err
  }
}

const DEV_COURSES: { name: string; code: string; color: string }[] = [
  { name: 'Sample Course One', code: 'DEMO 101', color: '#818cf8' },
  { name: 'Sample Course Two', code: 'DEMO 202', color: '#34d399' },
  { name: 'Sample Course Three', code: 'DEMO 310', color: '#fb7185' }
]

function devDate(offsetDays: number): string {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  const p = (n: number): string => (n < 10 ? `0${n}` : String(n))
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** Synthetic tasks/courses for the isolated dev build. Never uses real data. */
function seedDevData(database: DatabaseSync): void {
  const count = database.prepare('SELECT COUNT(*) AS n FROM courses').get() as unknown as {
    n: number
  }
  if (count.n > 0) return

  const now = new Date().toISOString()
  const insertCourse = database.prepare(
    'INSERT INTO courses (name, code, color, instructor, created_at) VALUES (?, ?, ?, ?, ?)'
  )
  const insertTask = database.prepare(
    `INSERT INTO tasks (title, notes, priority, category, course_id, due_date, due_time, created_at, completed)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`
  )
  database.exec('BEGIN;')
  try {
    const ids = DEV_COURSES.map((c) =>
      Number(insertCourse.run(c.name, c.code, c.color, '', now).lastInsertRowid)
    )
    insertTask.run('DEMO 101 - Read chapter 1', '', 'medium', 'academic', ids[0], devDate(0), null, now)
    insertTask.run('DEMO 202 - Lab report', '', 'high', 'academic', ids[1], devDate(2), '14:00', now)
    insertTask.run('DEMO 310 - Problem set', '', 'urgent', 'academic', ids[2], devDate(-1), null, now)
    insertTask.run('DEMO 101 - Group project', '', 'medium', 'academic', ids[0], devDate(5), null, now)
    insertTask.run('Personal - Buy groceries', '', 'low', 'personal', null, null, null, now)
    database.exec('COMMIT;')
  } catch (err) {
    database.exec('ROLLBACK;')
    throw err
  }
}

export function initDatabase(dir: string): DatabaseSync {
  fs.mkdirSync(dir, { recursive: true })
  const dbPath = path.join(dir, 'donny.db')
  const database = new DatabaseSync(dbPath)
  database.exec('PRAGMA journal_mode = WAL;')
  database.exec('PRAGMA foreign_keys = ON;')
  migrate(database)
  if (IS_DEV) seedDevData(database)
  else seedCourses(database)
  db = database
  return database
}

export function getDb(): DatabaseSync {
  if (!db) throw new Error('Database has not been initialized')
  return db
}
