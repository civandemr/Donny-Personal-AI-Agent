import { useCallback, useEffect, useState } from 'react'
import type { CleanupPreview, CleanupResult, FeedState, TermSettings } from '@shared/types'
import { useStore } from '../store'
import { Button, Dot } from './ui'
import { RefreshIcon, TrashIcon } from './Icon'

function formatSyncTime(iso: string | null): string {
  if (!iso) return 'Never'
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  })
}

function FeedStatus({ feed }: { feed: FeedState }) {
  if (feed.syncing) {
    return <span className="text-[11px] font-medium text-ink-2">Syncing…</span>
  }
  if (feed.lastSyncError) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <Dot color="#f87171" size={7} />
        <span className="text-[11px] font-medium text-[#f87171]">Error</span>
      </span>
    )
  }
  if (feed.lastSyncAt && feed.lastSyncCount === 0) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <Dot color="#fbbf24" size={7} />
        <span className="text-[11px] font-medium text-[#fbbf24]">0 events</span>
      </span>
    )
  }
  if (feed.lastSyncAt) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <Dot color="#34d399" size={7} />
        <span className="text-[11px] font-medium text-ink-2">Connected</span>
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      <Dot color="#64646f" size={7} />
      <span className="text-[11px] font-medium text-ink-3">Not synced</span>
    </span>
  )
}

export function IntegrationsPanel() {
  const { courses, refresh, prefs, setPrefs } = useStore()
  const [feeds, setFeeds] = useState<FeedState[]>([])
  const [term, setTermState] = useState<TermSettings>({ label: '', start: '', end: '' })
  const [newCourseId, setNewCourseId] = useState<number | ''>('')
  const [newUrl, setNewUrl] = useState('')
  const [importCourseId, setImportCourseId] = useState<number | ''>('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [confirmRemove, setConfirmRemove] = useState<number | null>(null)
  const [preview, setPreview] = useState<CleanupPreview | null>(null)
  const [cleanupResult, setCleanupResult] = useState<CleanupResult | null>(null)
  const [homeUrl, setHomeUrl] = useState(prefs.brightspaceHomeUrl)

  useEffect(() => {
    setHomeUrl(prefs.brightspaceHomeUrl)
  }, [prefs.brightspaceHomeUrl])

  const load = useCallback(async () => {
    const [feedList, termSettings] = await Promise.all([
      window.donny.integrations.listFeeds(),
      window.donny.integrations.getTerm()
    ])
    setFeeds(feedList)
    setTermState(termSettings)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    return window.donny.integrations.onSynced(() => {
      void load()
    })
  }, [load])

  const saveTerm = useCallback(async () => {
    setBusy(true)
    setMessage(null)
    try {
      setTermState(await window.donny.integrations.setTerm(term))
      setMessage('Term saved')
    } finally {
      setBusy(false)
    }
  }, [term])

  const addFeed = useCallback(async () => {
    if (newCourseId === '') {
      setMessage('Choose a course for this feed')
      return
    }
    if (!newUrl.trim()) {
      setMessage('Paste the private ICS feed URL')
      return
    }
    setBusy(true)
    setMessage(null)
    try {
      setFeeds(await window.donny.integrations.addFeed(Number(newCourseId), newUrl.trim()))
      setNewUrl('')
      void refresh()
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to add feed')
    } finally {
      setBusy(false)
    }
  }, [newCourseId, newUrl, refresh])

  const assign = useCallback(
    async (id: number, courseId: number) => {
      setBusy(true)
      setMessage(null)
      try {
        setFeeds(await window.donny.integrations.assignFeed(id, courseId))
      } catch (err) {
        setMessage(err instanceof Error ? err.message : 'Failed to assign course')
      } finally {
        setBusy(false)
      }
    },
    []
  )

  const removeFeed = useCallback(
    async (id: number) => {
      setBusy(true)
      setMessage(null)
      setConfirmRemove(null)
      try {
        setFeeds(await window.donny.integrations.removeFeed(id))
        void refresh()
      } finally {
        setBusy(false)
      }
    },
    [refresh]
  )

  const syncFeed = useCallback(async (id: number) => {
    setBusy(true)
    setMessage(null)
    try {
      setFeeds(await window.donny.integrations.syncFeed(id))
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Sync failed')
    } finally {
      setBusy(false)
    }
  }, [])

  const syncAll = useCallback(async () => {
    setBusy(true)
    setMessage(null)
    try {
      setFeeds(await window.donny.integrations.syncAll())
    } finally {
      setBusy(false)
    }
  }, [])

  const importFile = useCallback(async () => {
    if (importCourseId === '') {
      setMessage('Choose a course to import into')
      return
    }
    setBusy(true)
    setMessage(null)
    try {
      const result = await window.donny.integrations.importFile(Number(importCourseId))
      if (!result.canceled) {
        setMessage(`Imported ${result.imported} event${result.imported === 1 ? '' : 's'}`)
        void refresh()
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Import failed')
    } finally {
      setBusy(false)
    }
  }, [importCourseId, refresh])

  const runPreview = useCallback(async () => {
    setBusy(true)
    setCleanupResult(null)
    try {
      setPreview(await window.donny.integrations.cleanupPreview())
    } finally {
      setBusy(false)
    }
  }, [])

  const runCleanup = useCallback(async () => {
    setBusy(true)
    setMessage(null)
    try {
      const result = await window.donny.integrations.cleanup()
      setCleanupResult(result)
      setPreview(null)
      void refresh()
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Cleanup failed')
    } finally {
      setBusy(false)
    }
  }, [refresh])

  const courseOptions = courses.map((c) => (
    <option key={c.id} value={c.id}>
      {c.code ? `${c.code} — ${c.name}` : c.name}
    </option>
  ))

  return (
    <section className="space-y-4 rounded-2xl border border-line bg-surface p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">
          Brightspace calendars
        </h3>
        <Button variant="subtle" size="sm" onClick={() => void syncAll()} disabled={busy}>
          <RefreshIcon width={13} height={13} />
          Sync all
        </Button>
      </div>

      <div className="space-y-2 rounded-xl border border-line bg-surface-2 p-3">
        <p className="text-[11px] font-medium text-ink-2">Academic term</p>
        <div className="flex flex-wrap items-end gap-2">
          <input
            value={term.label}
            onChange={(e) => setTermState({ ...term, label: e.target.value })}
            placeholder="Fall 2026"
            className="h-8 w-28 rounded-lg border border-line bg-surface px-2.5 text-[12px] text-ink outline-none focus:border-line-strong"
          />
          <input
            type="date"
            value={term.start}
            onChange={(e) => setTermState({ ...term, start: e.target.value })}
            className="h-8 rounded-lg border border-line bg-surface px-2.5 text-[12px] text-ink outline-none focus:border-line-strong"
          />
          <span className="text-[11px] text-ink-3">to</span>
          <input
            type="date"
            value={term.end}
            onChange={(e) => setTermState({ ...term, end: e.target.value })}
            className="h-8 rounded-lg border border-line bg-surface px-2.5 text-[12px] text-ink outline-none focus:border-line-strong"
          />
          <Button variant="subtle" size="sm" onClick={() => void saveTerm()} disabled={busy}>
            Save
          </Button>
        </div>
        <p className="text-[10px] text-ink-3">Only events within this term are imported.</p>
      </div>

      <div className="space-y-2 rounded-xl border border-line bg-surface-2 p-3">
        <p className="text-[11px] font-medium text-ink-2">Brightspace homepage (fallback)</p>
        <input
          type="url"
          value={homeUrl}
          onChange={(e) => setHomeUrl(e.target.value)}
          onBlur={() => void setPrefs({ brightspaceHomeUrl: homeUrl.trim() })}
          placeholder="https://brightspace.binghamton.edu/"
          spellCheck={false}
          className="h-8 w-full rounded-lg border border-line bg-surface px-2.5 text-[12px] text-ink outline-none placeholder:text-ink-3 focus:border-line-strong"
        />
        <p className="text-[10px] text-ink-3">
          Opened when a task has no assignment or course link. Only trusted Brightspace domains can
          be opened.
        </p>
      </div>

      {feeds.length === 0 ? (
        <p className="text-[12px] text-ink-3">
          No feeds yet. Add a private ICS URL and assign it to a course below.
        </p>
      ) : (
        <div className="space-y-2">
          {feeds.map((feed) => (
            <div key={feed.id} className="rounded-xl border border-line bg-surface-2 p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium text-ink">
                    {feed.courseId == null
                      ? 'Unassigned feed'
                      : feed.courseCode || feed.courseName}
                  </p>
                  <p className="truncate text-[11px] text-ink-3">
                    {feed.feedName || 'Brightspace calendar'}
                    {feed.courseId != null && feed.courseName && feed.courseCode
                      ? ` · ${feed.courseName}`
                      : ''}
                  </p>
                </div>
                <FeedStatus feed={feed} />
              </div>

              <p className="mt-1.5 text-[11px] text-ink-3">
                Last sync {formatSyncTime(feed.lastSyncAt)} ·{' '}
                <span className="tabular">{feed.lastSyncCount}</span> events
              </p>
              {feed.lastSyncError && (
                <p className="mt-1 text-[11px] text-[#f87171]">{feed.lastSyncError}</p>
              )}

              {feed.courseId == null && (
                <div className="mt-2 flex items-center gap-2">
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) void assign(feed.id, Number(e.target.value))
                    }}
                    className="h-7 rounded-lg border border-line bg-surface px-2 text-[11px] text-ink-2 outline-none"
                  >
                    <option value="">Assign course…</option>
                    {courseOptions}
                  </select>
                </div>
              )}

              <div className="mt-2 flex flex-wrap gap-2">
                {confirmRemove === feed.id ? (
                  <>
                    <span className="text-[11px] text-ink-2">Remove feed and its events?</span>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => void removeFeed(feed.id)}
                      disabled={busy}
                    >
                      Remove
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(null)}>
                      Cancel
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      variant="subtle"
                      size="sm"
                      onClick={() => void syncFeed(feed.id)}
                      disabled={busy || feed.courseId == null}
                    >
                      <RefreshIcon width={12} height={12} />
                      Sync now
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => setConfirmRemove(feed.id)}
                      disabled={busy}
                    >
                      Disconnect
                    </Button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2 rounded-xl border border-line bg-surface-2 p-3">
        <p className="text-[11px] font-medium text-ink-2">Add a feed</p>
        <div className="flex flex-col gap-2">
          <select
            value={newCourseId}
            onChange={(e) => setNewCourseId(e.target.value ? Number(e.target.value) : '')}
            className="h-8 rounded-lg border border-line bg-surface px-2.5 text-[12px] text-ink outline-none focus:border-line-strong"
          >
            <option value="">Choose course…</option>
            {courseOptions}
          </select>
          <input
            type="url"
            value={newUrl}
            onChange={(e) => setNewUrl(e.target.value)}
            placeholder="https://… (private ICS feed URL)"
            spellCheck={false}
            className="h-8 w-full rounded-lg border border-line bg-surface px-2.5 text-[12px] text-ink outline-none placeholder:text-ink-3 focus:border-line-strong"
          />
          <div>
            <Button variant="primary" size="sm" onClick={() => void addFeed()} disabled={busy}>
              Add & sync
            </Button>
          </div>
        </div>
        <p className="text-[10px] text-ink-3">
          URLs are stored encrypted in your macOS Keychain and never shown again.
        </p>
      </div>

      <div className="space-y-2 rounded-xl border border-line bg-surface-2 p-3">
        <p className="text-[11px] font-medium text-ink-2">Import an ICS file</p>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={importCourseId}
            onChange={(e) => setImportCourseId(e.target.value ? Number(e.target.value) : '')}
            className="h-8 rounded-lg border border-line bg-surface px-2.5 text-[12px] text-ink outline-none focus:border-line-strong"
          >
            <option value="">Into course…</option>
            {courseOptions}
          </select>
          <Button variant="subtle" size="sm" onClick={() => void importFile()} disabled={busy}>
            Choose .ics file
          </Button>
        </div>
      </div>

      <div className="space-y-2 rounded-xl border border-line bg-surface-2 p-3">
        <p className="text-[11px] font-medium text-ink-2">Clean up imported events</p>
        <p className="text-[10px] text-ink-3">
          Removes previously imported calendar events. Manually created tasks are preserved. A
          database backup is made first.
        </p>

        {preview && (
          <div className="rounded-lg bg-white/[0.04] px-3 py-2 text-[11px] text-ink-2">
            {preview.importedCount} imported event{preview.importedCount === 1 ? '' : 's'} ·{' '}
            {preview.manualCount} manual task{preview.manualCount === 1 ? '' : 's'} (kept)
          </div>
        )}

        {cleanupResult && (
          <div className="rounded-lg bg-white/[0.04] px-3 py-2 text-[11px] text-ink-2">
            Removed {cleanupResult.deleted} imported event
            {cleanupResult.deleted === 1 ? '' : 's'}. Backup saved to{' '}
            <span className="text-ink-3">{cleanupResult.backupPath}</span>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {preview ? (
            <>
              <Button variant="danger" size="sm" onClick={() => void runCleanup()} disabled={busy}>
                <TrashIcon width={12} height={12} />
                Confirm cleanup
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setPreview(null)}>
                Cancel
              </Button>
            </>
          ) : (
            <Button variant="subtle" size="sm" onClick={() => void runPreview()} disabled={busy}>
              Preview cleanup
            </Button>
          )}
        </div>
      </div>

      {message && <p className="text-[11px] text-ink-2">{message}</p>}
    </section>
  )
}
