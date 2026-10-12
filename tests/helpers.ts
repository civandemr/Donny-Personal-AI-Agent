import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { getDb, initDatabase } from '../src/main/db'

/** Create an isolated, synthetic dev database in a temp directory. */
export function setupDb(): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(path.join(tmpdir(), 'donny-test-'))
  initDatabase(dir)
  // Keep the seeded courses/shortcuts that some suites rely on, but start with
  // an empty task table so routing/data tests are deterministic. All task data
  // in tests is synthetic and created explicitly.
  getDb().prepare('DELETE FROM tasks').run()
  return {
    dir,
    cleanup: () => {
      try {
        rmSync(dir, { recursive: true, force: true })
      } catch {
        /* ignore */
      }
    }
  }
}
