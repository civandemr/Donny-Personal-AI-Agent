import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/**
 * Safe migration of the legacy CampusFlow data directory to Donny.
 *
 * Rules:
 *  - Never overwrite an existing Donny database.
 *  - Always back up the legacy database before copying.
 *  - Never delete the legacy data (kept as a fallback).
 *  - The Chromium caches/Cookies are not copied (regenerated on launch).
 */

export const DONNY_DIR_NAME = 'Donny'
export const DONNY_DB = 'donny.db'

const LEGACY_DIR_NAMES = ['campusflow', 'CampusFlow']
const LEGACY_DB = 'campusflow.db'

export interface MigrationResult {
  migrated: boolean
  reason: string
  backupPath?: string
}

function copyDbSet(srcBase: string, destBase: string): void {
  fs.copyFileSync(srcBase, destBase)
  for (const ext of ['-wal', '-shm']) {
    if (fs.existsSync(srcBase + ext)) {
      fs.copyFileSync(srcBase + ext, destBase + ext)
    } else if (fs.existsSync(destBase + ext)) {
      fs.rmSync(destBase + ext)
    }
  }
}

/**
 * Create a consistent snapshot of a SQLite database. Prefers VACUUM INTO
 * (consolidates the WAL); falls back to a raw file-set copy.
 */
function snapshotDatabase(srcDb: string, destDb: string): void {
  try {
    const db = new DatabaseSync(srcDb, { readOnly: true })
    try {
      db.exec(`VACUUM INTO '${destDb.replace(/'/g, "''")}'`)
    } finally {
      db.close()
    }
  } catch {
    copyDbSet(srcDb, destDb)
  }
}

export function findLegacyDb(appDataDir: string): string | null {
  for (const name of LEGACY_DIR_NAMES) {
    const candidate = path.join(appDataDir, name, LEGACY_DB)
    if (fs.existsSync(candidate)) return candidate
  }
  return null
}

export function performMigration(appDataDir: string, version: string): MigrationResult {
  const donnyDir = path.join(appDataDir, DONNY_DIR_NAME)
  fs.mkdirSync(donnyDir, { recursive: true })
  const newDb = path.join(donnyDir, DONNY_DB)

  if (fs.existsSync(newDb)) {
    return { migrated: false, reason: 'Donny data already exists — migration skipped' }
  }

  const legacyDb = findLegacyDb(appDataDir)
  if (!legacyDb) {
    return { migrated: false, reason: 'No legacy CampusFlow data found' }
  }

  const backupsDir = path.join(donnyDir, 'backups')
  fs.mkdirSync(backupsDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backupPath = path.join(backupsDir, `campusflow-pre-donny-${stamp}.db`)

  // 1. Backup the legacy database first.
  snapshotDatabase(legacyDb, backupPath)

  // 2. Copy (never move) into the new Donny directory.
  try {
    snapshotDatabase(legacyDb, newDb)
  } catch (err) {
    for (const f of [newDb, `${newDb}-wal`, `${newDb}-shm`]) {
      if (fs.existsSync(f)) fs.rmSync(f)
    }
    throw new Error(
      `Database migration failed: ${err instanceof Error ? err.message : 'unknown error'}`
    )
  }

  // 3. Record what happened.
  fs.writeFileSync(
    path.join(donnyDir, 'migration.json'),
    JSON.stringify(
      { from: 'CampusFlow', legacyDb, at: new Date().toISOString(), version },
      null,
      2
    )
  )

  return { migrated: true, reason: 'Migrated data from CampusFlow to Donny', backupPath }
}
