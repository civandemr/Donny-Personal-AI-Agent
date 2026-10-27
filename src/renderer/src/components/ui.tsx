import type { ButtonHTMLAttributes, CSSProperties, HTMLAttributes, ReactNode } from 'react'
import { CheckIcon } from './Icon'

export function Dot({ color, size = 8 }: { color: string; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block shrink-0 rounded-full"
      style={{ width: size, height: size, backgroundColor: color }}
    />
  )
}

interface CheckboxProps extends Pick<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'aria-labelledby' | 'aria-describedby' | 'disabled'> {
  checked: boolean
  onChange: (checked: boolean) => void
  tone?: string
  size?: number
  /** Expands the clickable target without enlarging the visible control. */
  hitSize?: number
}

export function Checkbox({ checked, onChange, tone, size = 18, hitSize, ...rest }: CheckboxProps) {
  const color = tone ?? 'var(--color-accent)'
  const style = {
    width: size,
    height: size,
    borderColor: checked ? color : 'var(--checkbox-border, var(--color-control-border))',
    backgroundColor: checked ? color : 'transparent',
    ...(hitSize ? { '--checkbox-hit-size': `${hitSize}px` } : {})
  } as CSSProperties

  return (
    <button
      type="button"
      role="checkbox"
      aria-label="Toggle completion"
      {...rest}
      aria-checked={checked}
      data-checkbox-ring
      data-checked={checked ? 'true' : 'false'}
      onClick={(e) => {
        e.stopPropagation()
        onChange(!checked)
      }}
      className={`ui-checkbox group relative shrink-0 rounded-full border transition-[transform,background-color,border-color] duration-[var(--motion-feedback)] ease-out app-no-drag active:scale-[0.85] disabled:opacity-[var(--opacity-disabled)] disabled:pointer-events-none ${
        hitSize ? 'ui-checkbox-hit' : ''
      }`}
      style={style}
    >
      {checked && (
        <span
          className="cf-ring pointer-events-none absolute inset-0 rounded-full"
          style={{ '--cf-tone': color } as CSSProperties}
        />
      )}
      {checked && (
        <span className="cf-check-pop absolute inset-0 flex items-center justify-center">
          <CheckIcon
            width={size * 0.62}
            height={size * 0.62}
            strokeWidth={3.2}
            className="cf-check-draw text-bg"
          />
        </span>
      )}
    </button>
  )
}

export type ButtonVariant = 'ghost' | 'subtle' | 'primary' | 'danger'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: 'sm' | 'md'
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  ghost: 'text-ink-2 hover:text-ink hover:bg-interaction-hover active:bg-interaction-pressed',
  subtle: 'text-ink bg-interaction-hover hover:bg-interaction-pressed active:bg-track border border-line',
  primary: 'text-on-accent bg-accent hover:bg-accent-strong active:bg-accent',
  danger: 'text-danger hover:bg-danger/[0.12] active:bg-danger/[0.2]'
}

const SIZE_CLASSES: Record<'sm' | 'md', string> = {
  sm: 'h-7 px-2.5 text-label gap-1',
  md: 'h-8 px-3.5 text-body gap-1.5'
}

export function Button({
  variant = 'ghost',
  size = 'md',
  className = '',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center rounded-control font-medium transition-colors duration-[var(--motion-fast)] disabled:opacity-[var(--opacity-disabled)] disabled:pointer-events-none ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  )
}

export function ProgressBar({ value, tone }: { value: number; tone?: string }) {
  const pct = Math.max(0, Math.min(100, value))
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-track">
      <div
        className="h-full rounded-full transition-[width] duration-[var(--motion-emphasis)]"
        style={{ width: `${pct}%`, backgroundColor: tone ?? 'var(--color-accent)' }}
      />
    </div>
  )
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1 py-10 text-center">
      <p className="text-body font-medium text-ink-2">{title}</p>
      {hint && <p className="text-label text-ink-2">{hint}</p>}
    </div>
  )
}

export function SectionHeader({
  title,
  action,
  count
}: {
  title: string
  action?: ReactNode
  count?: number
}) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-2 px-1">
      <div className="flex min-w-0 items-center gap-2">
        <h2 className="min-w-0 break-words text-caption font-semibold uppercase tracking-[var(--tracking-section)] text-ink-2">
          {title}
        </h2>
        {typeof count === 'number' && (
          <span className="tabular rounded-full bg-interaction-hover px-1.5 py-px text-[10px] font-medium text-ink-2">
            {count}
          </span>
        )}
      </div>
      {action}
    </div>
  )
}

/** Uses native button semantics. The accessible name is mandatory. */
export interface IconButtonProps extends Omit<ButtonProps, 'aria-label'> {
  'aria-label': string
}

export function IconButton({ size = 'md', className = '', children, style, ...rest }: IconButtonProps) {
  return (
    <Button
      {...rest}
      size={size}
      className={`${size === 'sm' ? 'w-7' : 'w-8'} shrink-0 ${className}`}
      style={{ paddingInline: 0, ...style }}
    >
      <span aria-hidden="true" className="inline-flex">{children}</span>
    </Button>
  )
}

export interface SurfaceProps extends HTMLAttributes<HTMLDivElement> {
  elevation?: 'base' | 'raised' | 'overlay'
  /** Opt in only when descendants need container queries. */
  container?: boolean
}

const SURFACE_CLASSES = {
  base: 'bg-panel',
  raised: 'bg-elevated shadow-surface',
  overlay: 'bg-overlay shadow-overlay'
}

export function Surface({ elevation = 'base', container = false, className = '', ...rest }: SurfaceProps) {
  return (
    <div
      className={`min-w-0 rounded-panel border border-border ${SURFACE_CLASSES[elevation]} ${container ? 'ui-panel-container' : ''} ${className}`}
      {...rest}
    />
  )
}

export type StatusTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info'
const STATUS_COLORS: Record<StatusTone, string> = {
  neutral: 'var(--color-ink-2)',
  success: 'var(--color-success)',
  warning: 'var(--color-warning)',
  danger: 'var(--color-danger)',
  info: 'var(--color-info)'
}

/** Always includes visible text; announcements are opt-in for changing status. */
export function StatusIndicator({
  tone = 'neutral', label, announce = false, className = ''
}: { tone?: StatusTone; label: string; announce?: boolean; className?: string }) {
  return (
    <span
      role={announce ? 'status' : undefined}
      className={`inline-flex min-w-0 items-center gap-1 text-label text-ink-2 ${className}`}
    >
      <Dot color={STATUS_COLORS[tone]} />
      <span className="min-w-0 break-words">{label}</span>
    </span>
  )
}
