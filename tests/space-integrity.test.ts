import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { setupDb } from './helpers'
import { getDb, initDatabase, ORPHAN_DETACH_MIGRATION } from '../src/main/db'
import * as courses from '../src/main/db/courses'
import * as tasks from '../src/main/db/tasks'
import * as feeds from '../src/main/db/feeds'
import type { ExternalTaskSpec } from '../src/main/db/tasks'

let ctx: ReturnType<typeof setupDb>
beforeEach(() => { ctx = setupDb() })
afterEach(() => { getDb().close(); ctx.cleanup() })

function orphanCount(): number {
  return (getDb()
    .prepare('SELECT COUNT(*) AS n FROM tasks WHERE feed_id IS NOT NULL AND feed_id NOT IN (SELECT id FROM feeds)')
    .get() as unknown as { n: number }).n
}

function importedTask(spec: Partial<ExternalTaskSpec> & { title: string }): ExternalTaskSpec & { title: string } {
  return {
    feedId: null, externalId: 'ext-1', externalSource: 'brightspace', recurrenceId: null, externalUrl: null,
    notes: '', dueDate: '2030-01-01', dueTime: null, courseId: null, ...spec
  }
}

test('deleting an empty Space removes it and loses nothing', () => {
  const before = tasks.listTasks().length
  const space = courses.createCourse({ name: 'Empty Space' })
  courses.deleteCourse(space.id)
  assert.equal(courses.getCourse(space.id), undefined)
  assert.equal(tasks.listTasks().length, before)
  assert.equal(orphanCount(), 0)
})

test('deleting a Space keeps user-created tasks, unassigned', () => {
  const space = courses.createCourse({ name: 'Manual Space' })
  const task = tasks.createTask({ title: 'Manual task', courseId: space.id })
  courses.deleteCourse(space.id)
  const after = tasks.getTask(task.id)
  assert.ok(after)
  assert.equal(after.title, 'Manual task')
  assert.equal(after.courseId, null)
})

test('deleting a Space with a connected feed detaches its imported tasks (no orphans)', () => {
  const space = courses.createCourse({ name: 'Brightspace Space' })
  const feed = feeds.createFeed(space.id, 'encrypted-url', 'Academic calendar')
  const imported = tasks.upsertExternal(importedTask({
    feedId: feed.id, externalId: 'bs-1', courseId: space.id,
    externalUrl: 'https://brightspace.example/event', title: 'Assignment'
  }))

  courses.deleteCourse(space.id)

  assert.equal(feeds.getFeed(feed.id), undefined, 'feed is cascade-deleted')
  const after = tasks.getTask(imported.id)
  assert.ok(after, 'imported task is not destroyed')
  assert.equal(after.title, 'Assignment')
  assert.equal(after.externalSource, null)
  assert.equal(after.externalId, null)
  assert.equal(after.externalUrl, null)
  assert.equal(after.courseId, null)
  const row = getDb().prepare('SELECT feed_id, recurrence_id FROM tasks WHERE id = ?').get(imported.id) as
    { feed_id: number | null; recurrence_id: string | null }
  assert.equal(row.feed_id, null)
  assert.equal(row.recurrence_id, null)
  assert.equal(orphanCount(), 0)
})

test('file-imported (feed-less) tasks are detached when their Space is deleted', () => {
  const space = courses.createCourse({ name: 'File Space' })
  const imported = tasks.upsertExternal(importedTask({
    externalSource: 'ics-file', externalId: 'file-1', courseId: space.id, title: 'File import'
  }))
  courses.deleteCourse(space.id)
  const after = tasks.getTask(imported.id)
  assert.ok(after)
  assert.equal(after.externalSource, null)
  assert.equal(after.externalId, null)
  assert.equal(after.courseId, null)
})

test('repeated deletion attempts are idempotent and never corrupt data', () => {
  const space = courses.createCourse({ name: 'Repeat Space' })
  const task = tasks.createTask({ title: 'Stays', courseId: space.id })
  courses.deleteCourse(space.id)
  courses.deleteCourse(space.id)
  courses.deleteCourse(space.id)
  assert.equal(courses.getCourse(space.id), undefined)
  assert.ok(tasks.getTask(task.id))
  assert.equal(orphanCount(), 0)
})

test('imported tasks are read-only: content edits and delete throw, completion is preserved', () => {
  const space = courses.createCourse({ name: 'Readonly Space' })
  const imported = tasks.upsertExternal(importedTask({ externalSource: 'ics-file', courseId: space.id, title: 'Readonly task' }))

  assert.throws(() => tasks.updateTask(imported.id, { title: 'Hacked' }), /managed by an imported calendar/)
  assert.throws(() => tasks.updateTask(imported.id, { dueDate: '2031-01-01' }), /cannot be edited/)
  assert.throws(() => tasks.updateTask(imported.id, { courseId: null }), /cannot be edited/)
  assert.throws(() => tasks.deleteTask(imported.id), /cannot be deleted/)

  // Completion toggling is the one preserved, supported user action.
  assert.equal(tasks.setTaskCompleted(imported.id, true).completed, true)
  assert.equal(tasks.getTask(imported.id)!.completed, true)
  assert.equal(tasks.getTask(imported.id)!.title, 'Readonly task')
})

test('re-sync preserves completion, wins on feed-owned fields, and deduplicates', () => {
  const space = courses.createCourse({ name: 'Sync Space' })
  const spec = importedTask({ feedId: 7, externalId: 'sync-1', courseId: space.id, title: 'Sync title' })
  const first = tasks.upsertExternal(spec)
  tasks.setTaskCompleted(first.id, true)

  // The feed updates its title; the user's completion is preserved; the row is reused.
  const again = tasks.upsertExternal({ ...spec, title: 'Updated by feed' })
  assert.equal(again.id, first.id)
  assert.equal(again.title, 'Updated by feed')
  assert.equal(again.completed, true)

  // Content edits are blocked, so there is never a user edit to silently discard.
  assert.throws(() => tasks.updateTask(first.id, { title: 'User edit' }))

  assert.equal(tasks.listTasks().filter((t) => t.externalId === 'sync-1').length, 1)
})

test('migration detaches pre-existing orphaned imported tasks without deleting data', () => {
  const space = courses.createCourse({ name: 'Legacy Space' })
  const feed = feeds.createFeed(space.id, 'enc', 'Legacy feed')
  const imported = tasks.upsertExternal(importedTask({ feedId: feed.id, externalId: 'legacy-1', courseId: space.id, title: 'Legacy task' }))

  // Simulate the historical bug: the feed was deleted directly, leaving a dangling feed_id.
  feeds.deleteFeed(feed.id)
  assert.equal(
    (getDb().prepare('SELECT external_source FROM tasks WHERE id = ?').get(imported.id) as { external_source: string | null }).external_source,
    'brightspace'
  )

  // Apply the same statement the schema migration runs.
  getDb().exec(ORPHAN_DETACH_MIGRATION)

  const row = getDb().prepare('SELECT external_source, external_id, feed_id, recurrence_id FROM tasks WHERE id = ?').get(imported.id) as
    { external_source: string | null; external_id: string | null; feed_id: number | null; recurrence_id: string | null }
  assert.equal(row.external_source, null)
  assert.equal(row.external_id, null)
  assert.equal(row.feed_id, null)
  assert.equal(row.recurrence_id, null)
  assert.equal(tasks.getTask(imported.id)!.title, 'Legacy task', 'user data is preserved, not deleted')
})
