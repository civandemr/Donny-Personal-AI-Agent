import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { useStore } from '../store'
import { ProfilePanel } from '../components/ProfilePanel'
import { IntegrationsPanel } from '../components/IntegrationsPanel'
import { AISettingsPanel } from '../components/AISettingsPanel'
import { QuickAccessSection } from '../components/QuickAccess'
import { APP_DISPLAY_NAME, IS_DEV } from '../lib/runtime'
import {
  CalendarIcon,
  ChatIcon,
  GearIcon,
  InboxIcon,
  InfoIcon,
  SparkleIcon
} from '../components/Icon'
import '../styles/settings.css'

const ACCENT_PRESETS = ['#9a79f2', '#7c8cf8', '#5b8def', '#6bd3c6', '#f0a86a', '#f87171']

type CategoryId = 'general' | 'appearance' | 'personalization' | 'integrations' | 'ai' | 'about'

const CATEGORIES: { id: CategoryId; label: string; Icon: ComponentType<{ width?: number; height?: number }> }[] = [
  { id: 'general', label: 'General', Icon: GearIcon },
  { id: 'appearance', label: 'Appearance', Icon: SparkleIcon },
  { id: 'personalization', label: 'Personalization', Icon: InboxIcon },
  { id: 'integrations', label: 'Integrations', Icon: CalendarIcon },
  { id: 'ai', label: 'AI & Models', Icon: ChatIcon },
  { id: 'about', label: 'About', Icon: InfoIcon }
]

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`settings-switch ${checked ? 'is-on' : ''}`}
    >
      <span className="settings-switch-knob" />
    </button>
  )
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="settings-row">
      <div className="settings-row-text">
        <p className="settings-row-label">{label}</p>
        {hint && <p className="settings-row-hint">{hint}</p>}
      </div>
      {children}
    </div>
  )
}

function GeneralSettings() {
  const { prefs, setPrefs, setAlwaysOnTop } = useStore()
  return (
    <div className="settings-group">
      <h3 className="settings-group-title">Window</h3>
      <Row label="Always on top" hint="Keep Donny floating above other windows">
        <Switch checked={prefs.alwaysOnTop} onChange={(v) => void setAlwaysOnTop(v)} label="Always on top" />
      </Row>
      <Row label="Launch at login" hint="Start Donny automatically when you log in">
        <Switch checked={prefs.launchAtLogin} onChange={(v) => void setPrefs({ launchAtLogin: v })} label="Launch at login" />
      </Row>
    </div>
  )
}

function AppearanceSettings() {
  const { prefs, setPrefs } = useStore()
  return (
    <div className="settings-group">
      <h3 className="settings-group-title">Accent color</h3>
      <div className="settings-accents">
        {ACCENT_PRESETS.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => void setPrefs({ accent: c })}
            className={`settings-accent ${prefs.accent === c ? 'is-active' : ''}`}
            style={{ backgroundColor: c }}
            aria-label={`Accent ${c}`}
            aria-pressed={prefs.accent === c}
          />
        ))}
      </div>
    </div>
  )
}

function AboutSettings({ version }: { version: string }) {
  return (
    <div className="settings-group">
      <div className="settings-about">
        <p className="settings-about-name">Donny</p>
        <p className="settings-about-tagline">Your second mind — a general-purpose personal AI assistant.</p>
        <p className="settings-about-meta">
          {APP_DISPLAY_NAME} {version || '—'} · All data is stored locally on this Mac.
        </p>
        {IS_DEV && <span className="settings-dev-badge">DEVELOPMENT BUILD</span>}
      </div>
      <button type="button" onClick={() => window.donny.app.quit()} className="settings-danger">
        Quit Donny
      </button>
    </div>
  )
}

function CategoryPage({ id, version }: { id: CategoryId; version: string }) {
  switch (id) {
    case 'general':
      return <GeneralSettings />
    case 'appearance':
      return <AppearanceSettings />
    case 'personalization':
      return <ProfilePanel />
    case 'integrations':
      return (
        <>
          <IntegrationsPanel />
          <QuickAccessSection />
        </>
      )
    case 'ai':
      return <AISettingsPanel />
    case 'about':
      return <AboutSettings version={version} />
  }
}

export function SettingsView() {
  const [category, setCategory] = useState<CategoryId>('general')
  const [version, setVersion] = useState('')

  useEffect(() => {
    void window.donny.app.getInfo().then((info) => setVersion(info.version))
  }, [])

  const active = CATEGORIES.find((c) => c.id === category) ?? CATEGORIES[0]

  return (
    <div className="donny-settings">
      <div className="donny-settings-grid">
        <aside className="donny-settings-nav">
          <h2 className="donny-settings-nav-title">Settings</h2>
          <nav className="donny-settings-nav-list" aria-label="Settings categories">
            {CATEGORIES.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setCategory(id)}
                aria-current={category === id ? 'page' : undefined}
                className={`donny-settings-nav-item ${category === id ? 'is-active' : ''}`}
              >
                <Icon width={15} height={15} />
                <span>{label}</span>
              </button>
            ))}
          </nav>
        </aside>

        <div className="donny-settings-content">
          <div className="donny-settings-content-inner">
            <h2 className="donny-settings-category-title">{active.label}</h2>
            <CategoryPage id={category} version={version} />
          </div>
        </div>
      </div>
    </div>
  )
}
