import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { CleanupPreview, CleanupResult } from '../../shared/types'
import { getDb } from '../db'
import * as taskDb from '../db/tasks'

export function cleanupPreview(): CleanupPreview {
  return {
    importedCount: taskDb.countImportedTasks(),
    manualCount: taskDb.countManualTasks()
  }
}

export function cleanupImported(): CleanupResult {
  const backupsDir = path.join(app.getPath('userData'), 'backups')
  fs.mkdirSync(backupsDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backupPath = path.join(backupsDir, `donny-backup-${stamp}.db`)
  getDb().exec(`VACUUM INTO '${backupPath.replace(/'/g, "''")}'`)
  const deleted = taskDb.deleteImportedTasks()
  return { deleted, backupPath }
}
