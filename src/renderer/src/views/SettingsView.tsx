import { useEffect, useState } from 'react'
import { useStore } from '../store'
import { IntegrationsPanel } from '../components/IntegrationsPanel'
import { AISettingsPanel } from '../components/AISettingsPanel'
import { ProfilePanel } from '../components/ProfilePanel'

const ACCENT_PRESETS = ['#9a79f2', '#7c8cf8', '#5b8def', '#6bd3c6', '#f0a86a', '#f87171']

function Toggle({
  checked,
  onChange,
  label,
  hint
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  hint: string
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-1">
      <div>
        <p className="text-[13px] font-medium text-ink">{label}</p>
        <p className="text-[11px] text-ink-3">{hint}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors ${
          checked ? 'bg-accent' : 'bg-white/[0.14]'
        }`}
      >
        <span
          className={`absolute left-[2px] top-[2px] h-[18px] w-[18px] rounded-full bg-white transition-transform duration-200 ease-out ${
            checked ? 'translate-x-4' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  )
}

export function SettingsView() {
  const { prefs, setPrefs, setAlwaysOnTop } = useStore()
  const [version, setVersion] = useState('')

  useEffect(() => {
    void window.donny.app.getInfo().then((info) => setVersion(info.version))
  }, [])

  return (
    <div className="h-full overflow-y-auto p-5">
      <h2 className="mb-2 text-[15px] font-semibold text-ink">Settings</h2>

      <div className="max-w-md space-y-4">
        <section className="rounded-2xl border border-line bg-surface p-4">
          <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-3">
            Window
          </h3>
          <Toggle
            checked={prefs.alwaysOnTop}
            onChange={(v) => void setAlwaysOnTop(v)}
            label="Always on top"
            hint="Keep Donny floating above other windows"
          />
          <div className="my-2 h-px bg-line" />
          <Toggle
            checked={prefs.launchAtLogin}
            onChange={(v) => void setPrefs({ launchAtLogin: v })}
            label="Launch at login"
            hint="Start Donny when you log in"
          />
        </section>

        <section className="rounded-2xl border border-line bg-surface p-4">
          <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-3">
            Appearance
          </h3>
          <div className="flex flex-wrap gap-2">
            {ACCENT_PRESETS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => void setPrefs({ accent: c })}
                className={`h-7 w-7 rounded-full transition-transform ${
                  prefs.accent === c
                    ? 'scale-110 ring-2 ring-white/60 ring-offset-2 ring-offset-surface'
                    : ''
                }`}
                style={{ backgroundColor: c }}
                aria-label={`Accent ${c}`}
              />
            ))}
          </div>
        </section>

        <ProfilePanel />

        <IntegrationsPanel />

        <AISettingsPanel />

        <section className="rounded-2xl border border-line bg-surface p-4">
          <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-3">
            About
          </h3>
          <p className="text-[13px] text-ink">Donny {version}</p>
          <p className="mt-0.5 text-[11px] text-ink-3">
            A widget-first productivity app for students. All data is stored locally.
          </p>
          <button
            type="button"
            onClick={() => window.donny.app.quit()}
            className="mt-3 rounded-lg px-3 py-1.5 text-[12px] font-medium text-[#f87171] transition-colors hover:bg-[#f87171]/[0.12]"
          >
            Quit Donny
          </button>
        </section>
      </div>
    </div>
  )
}
