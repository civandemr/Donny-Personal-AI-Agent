import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react'
import { CheckIcon } from './Icon'

export function Dot({ color, size = 8 }: { color: string; size?: number }) {
  return (
    <span
      className="inline-block shrink-0 rounded-full"
      style={{ width: size, height: size, backgroundColor: color }}
    />
  )
}

interface CheckboxProps {
  checked: boolean
  onChange: (checked: boolean) => void
  tone?: string
  size?: number
}

export function Checkbox({ checked, onChange, tone, size = 18 }: CheckboxProps) {
  const color = tone ?? 'var(--color-accent)'
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={(e) => {
        e.stopPropagation()
        onChange(!checked)
      }}
      className="group relative shrink-0 rounded-full border transition-[transform,background-color,border-color] duration-150 ease-out app-no-drag active:scale-[0.85]"
      style={{
        width: size,
        height: size,
        borderColor: checked ? color : 'rgba(255,255,255,0.24)',
        backgroundColor: checked ? color : 'transparent'
      }}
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
            className="cf-check-draw text-[#0a0a0e]"
          />
        </span>
      )}
    </button>
  )
}

type ButtonVariant = 'ghost' | 'subtle' | 'primary' | 'danger'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: 'sm' | 'md'
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  ghost: 'text-ink-2 hover:text-ink hover:bg-white/[0.06]',
  subtle: 'text-ink bg-white/[0.06] hover:bg-white/[0.1] border border-line',
  primary: 'text-white bg-accent hover:bg-accent-strong',
  danger: 'text-[#f87171] hover:bg-[#f87171]/[0.12]'
}

const SIZE_CLASSES: Record<'sm' | 'md', string> = {
  sm: 'h-7 px-2.5 text-xs gap-1',
  md: 'h-8 px-3.5 text-[13px] gap-1.5'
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
      className={`inline-flex items-center justify-center rounded-lg font-medium transition-colors duration-100 disabled:opacity-40 disabled:pointer-events-none ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  )
}

export function ProgressBar({ value, tone }: { value: number; tone?: string }) {
  const pct = Math.max(0, Math.min(100, value))
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
      <div
        className="h-full rounded-full transition-all duration-300"
        style={{ width: `${pct}%`, backgroundColor: tone ?? 'var(--color-accent)' }}
      />
    </div>
  )
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1 py-10 text-center">
      <p className="text-[13px] font-medium text-ink-2">{title}</p>
      {hint && <p className="text-xs text-ink-3">{hint}</p>}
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
    <div className="flex items-center justify-between px-1">
      <div className="flex items-center gap-2">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">
          {title}
        </h2>
        {typeof count === 'number' && (
          <span className="tabular rounded-full bg-white/[0.06] px-1.5 py-px text-[10px] font-medium text-ink-2">
            {count}
          </span>
        )}
      </div>
      {action}
    </div>
  )
}
