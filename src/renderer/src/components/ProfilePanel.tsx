import { useEffect, useMemo, useState } from 'react'
import type { PreferredLanguage, UserProfile } from '@shared/types'
import { Button } from './ui'

function systemTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

function timezoneOptions(): string[] {
  try {
    const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
    const zones = intl.supportedValuesOf?.('timeZone')
    if (zones && zones.length) return zones
  } catch {
    /* fall through */
  }
  return [systemTimeZone()]
}

const LANGUAGE_OPTIONS: { value: PreferredLanguage; label: string }[] = [
  { value: 'auto', label: 'Auto (match me)' },
  { value: 'en', label: 'English' },
  { value: 'tr', label: 'Turkish' }
]

export function ProfilePanel() {
  const [draft, setDraft] = useState<UserProfile | null>(null)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)

  const timezones = useMemo(timezoneOptions, [])

  useEffect(() => {
    let cancelled = false
    void window.donny.profile.get().then((profile) => {
      if (!cancelled) setDraft(profile)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const patch = (next: Partial<UserProfile>): void => {
    setDraft((d) => (d ? { ...d, ...next } : d))
    setStatus(null)
  }

  const save = async (): Promise<void> => {
    if (!draft) return
    setSaving(true)
    setStatus(null)
    try {
      const saved = await window.donny.profile.update({
        displayName: draft.displayName,
        preferredLanguage: draft.preferredLanguage,
        university: draft.university,
        timezoneMode: draft.timezoneMode,
        manualTimezone: draft.timezoneMode === 'manual' ? draft.manualTimezone : null
      })
      setDraft(saved)
      setStatus({ kind: 'ok', text: 'Profile saved.' })
    } catch (err) {
      setStatus({ kind: 'error', text: err instanceof Error ? err.message : 'Could not save profile.' })
    } finally {
      setSaving(false)
    }
  }

  const clear = async (): Promise<void> => {
    setSaving(true)
    setStatus(null)
    try {
      const cleared = await window.donny.profile.clear()
      setDraft(cleared)
      setConfirmClear(false)
      setStatus({ kind: 'ok', text: 'Profile cleared.' })
    } catch (err) {
      setStatus({ kind: 'error', text: err instanceof Error ? err.message : 'Could not clear profile.' })
    } finally {
      setSaving(false)
    }
  }

  if (!draft) {
    return (
      <section className="rounded-2xl border border-line bg-surface p-4">
        <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-3">
          Personal Profile
        </h3>
        <p className="text-[12px] text-ink-3">Loading…</p>
      </section>
    )
  }

  const fieldClass =
    'h-8 w-full rounded-lg border border-line bg-surface px-2.5 text-[12px] text-ink outline-none focus:border-line-strong'

  return (
    <section className="space-y-3 rounded-2xl border border-line bg-surface p-4">
      <div>
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">
          Personal Profile
        </h3>
        <p className="mt-0.5 text-[10px] text-ink-3">
          Optional and stored only on this Mac. Leave blank if you prefer.
        </p>
      </div>

      <label className="block space-y-1">
        <span className="text-[11px] font-medium text-ink-2">Display name</span>
        <input
          value={draft.displayName}
          maxLength={80}
          onChange={(e) => patch({ displayName: e.target.value })}
          placeholder="e.g. Civan"
          className={fieldClass}
        />
      </label>

      <label className="block space-y-1">
        <span className="text-[11px] font-medium text-ink-2">Preferred language</span>
        <select
          value={draft.preferredLanguage}
          onChange={(e) => patch({ preferredLanguage: e.target.value as PreferredLanguage })}
          className={fieldClass}
        >
          {LANGUAGE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>

      <label className="block space-y-1">
        <span className="text-[11px] font-medium text-ink-2">University or organization (optional)</span>
        <input
          value={draft.university}
          maxLength={120}
          onChange={(e) => patch({ university: e.target.value })}
          placeholder="e.g. Binghamton University"
          className={fieldClass}
        />
      </label>

      <div className="space-y-1">
        <span className="text-[11px] font-medium text-ink-2">Timezone</span>
        <select
          value={draft.timezoneMode}
          onChange={(e) => {
            const mode = e.target.value as UserProfile['timezoneMode']
            patch({
              timezoneMode: mode,
              manualTimezone: mode === 'manual' ? draft.manualTimezone ?? systemTimeZone() : null
            })
          }}
          className={fieldClass}
        >
          <option value="system">Use system timezone</option>
          <option value="manual">Choose manually</option>
        </select>
        {draft.timezoneMode === 'manual' && (
          <select
            value={draft.manualTimezone ?? ''}
            onChange={(e) => patch({ manualTimezone: e.target.value || null })}
            className={`${fieldClass} mt-1`}
          >
            {timezones.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        )}
        <p className="text-[10px] text-ink-3">
          {draft.timezoneMode === 'system'
            ? `Currently: ${systemTimeZone()}`
            : 'Dates and times are interpreted in this timezone.'}
        </p>
      </div>

      {status && (
        <p className={`text-[11px] ${status.kind === 'ok' ? 'text-[#34d399]' : 'text-[#f87171]'}`}>
          {status.text}
        </p>
      )}

      <div className="flex items-center gap-2 pt-1">
        <Button variant="primary" size="sm" onClick={() => void save()} disabled={saving}>
          Save
        </Button>
        {confirmClear ? (
          <>
            <Button variant="danger" size="sm" onClick={() => void clear()} disabled={saving}>
              Confirm clear
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirmClear(false)} disabled={saving}>
              Cancel
            </Button>
          </>
        ) : (
          <Button variant="subtle" size="sm" onClick={() => setConfirmClear(true)} disabled={saving}>
            Clear profile
          </Button>
        )}
      </div>
    </section>
  )
}
