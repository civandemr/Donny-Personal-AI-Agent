import { CORE_LABELS, type DonnyCoreState } from '../lib/coreState'

export interface DonnyCoreProps {
  state?: DonnyCoreState
  size?: number
  className?: string
}

// One approved orbital asset at every size; Vite includes it in the local bundle.
const coreImage = new URL('../assets/donny-core.png', import.meta.url).href

export function DonnyCore({ state = 'idle', size = 40, className = '' }: DonnyCoreProps) {
  return (
    <span className={`donny-core ${className}`} data-state={state}
      style={{ width: size, height: size }} role="img" aria-label={`Donny — ${CORE_LABELS[state]}`}>
      <img src={coreImage} width={size} height={size} alt="" draggable={false} aria-hidden="true" />
      {state === 'thinking' && <span className="donny-core-sweep" aria-hidden="true" />}
      {state === 'awaiting-approval' && <span className="donny-core-approval" aria-hidden="true">!</span>}
    </span>
  )
}
