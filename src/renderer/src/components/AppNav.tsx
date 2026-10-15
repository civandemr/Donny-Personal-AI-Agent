import { CORE_LABELS, type DonnyCoreState } from '../lib/coreState'
import type { AppNavTarget, WorkspacePage } from '../lib/navigation'
import { QuickAccessSection } from './QuickAccess'
import { DonnyCore } from './DonnyCore'
import { ProgressBar } from './ui'
import { BookIcon, CalendarIcon, ChartIcon, GearIcon, InboxIcon, SquarePenIcon } from './Icon'

interface AppNavProps {
  coreState: DonnyCoreState
  active: AppNavTarget
  onSelect: (target: AppNavTarget) => void
  pendingApprovals: number
  progress?: { percent: number; openCount: number }
  /** Start a fresh conversation; the draft is created lazily on first send. */
  onNewChat?: () => void
}

const NAV: { id: WorkspacePage; label: string; Icon: typeof InboxIcon }[] = [
  { id: 'tasks', label: 'Tasks', Icon: InboxIcon },
  { id: 'calendar', label: 'Calendar', Icon: CalendarIcon },
  { id: 'courses', label: 'Spaces', Icon: BookIcon },
  { id: 'stats', label: 'AI Usage', Icon: ChartIcon },
  { id: 'settings', label: 'Settings', Icon: GearIcon }
]

/**
 * One application navigation for both the conversation and Workspace. The
 * Donny identity itself is the entry to the full conversation — no second
 * Donny button and no duplicated Core.
 */
export function AppNav({ coreState, active, onSelect, pendingApprovals, progress, onNewChat }: AppNavProps) {
  return (
    <aside className="donny-workspace-rail donny-app-rail">
      <div className="donny-identity-row">
        <button
          type="button"
          className="donny-identity"
          onClick={() => onSelect('donny')}
          aria-label="Open Donny conversation"
          aria-current={active === 'donny' ? 'page' : undefined}
        >
          <DonnyCore size={30} state={coreState} />
          <span className="donny-identity-text">
            <span className="donny-identity-name">Donny</span>
            <span className="donny-identity-status">{CORE_LABELS[coreState]}</span>
          </span>
          {pendingApprovals > 0 && (
            <span className="donny-nav-dot" aria-label={`${pendingApprovals} pending`} />
          )}
        </button>
        {onNewChat && (
          <button
            type="button"
            className="donny-new-chat-button"
            onClick={onNewChat}
            title="New conversation"
            aria-label="New conversation"
          >
            <SquarePenIcon width={16} height={16} />
          </button>
        )}
      </div>

      <nav className="donny-workspace-nav" aria-label="Application">
        {NAV.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => onSelect(id)}
            aria-current={active === id ? 'page' : undefined}
            title={label}
            className={`donny-nav-item ${active === id ? 'is-active' : ''}`}
          >
            <Icon width={15} height={15} />
            <span className="donny-nav-label">{label}</span>
          </button>
        ))}
      </nav>

      <div className="donny-workspace-quick">
        <QuickAccessSection />
      </div>

      <div className="donny-app-spacer" />

      {progress && (
        <div className="donny-workspace-progress">
          <div className="flex items-baseline justify-between">
            <span className="tabular text-[18px] font-semibold text-text-primary">{progress.percent}%</span>
            <span className="text-[10px] text-text-muted">today</span>
          </div>
          <ProgressBar value={progress.percent} />
          <p className="mt-1.5 text-[10px] text-text-muted">
            <span className="tabular font-medium text-text-secondary">{progress.openCount}</span> open tasks
          </p>
        </div>
      )}
    </aside>
  )
}
