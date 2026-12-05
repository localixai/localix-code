/**
 * A breadcrumb menu's rows: a place to go, with its icon and what it holds.
 *
 * Taken from Localix Remote's web client (`apps/web/src/shared/ui/breadcrumb-rows.tsx`), so the phone has Remote's own
 * touch behaviour and look.
 */
import { Check } from 'lucide-react'
import type { ComponentProps, PointerEvent, ReactNode } from 'react'
import { ROW } from '../lib/kit.ts'
import { cn } from '../lib/utils.ts'
import { DropdownMenuItem } from './dropdown-menu.tsx'

/** The rows' own scroll area, so a footer row stays in view under a long list. */
export function BreadcrumbList({ children }: { children: ReactNode }) {
  return (
    <div
      data-slot="breadcrumb-select-list"
      className="scroll-edge-fade min-h-0 overflow-y-auto overscroll-contain scrollbar-thin"
    >
      {children}
    </div>
  )
}

/**
 * A row's name, cut with an ellipsis when it is long. Only a cut name gets its full text as a
 * tooltip, measured as the pointer comes in: a tooltip that repeats what the row already shows
 * is noise.
 */
function RowName({ label, className }: { label: string; className: string }) {
  const tellIfCut = (event: PointerEvent<HTMLSpanElement>): void => {
    const name = event.currentTarget
    name.title = name.scrollWidth > name.clientWidth ? label : ''
  }
  return (
    <span className={className} onPointerEnter={tellIfCut}>
      {label}
    </span>
  )
}

/**
 * One choice of a path menu: a leading glyph, the name on one line, and a check on the current
 * one, which also takes the accent fill. `actions` is the row's own menu (a "⋯" at its end).
 */
export function BreadcrumbRow({
  icon,
  mark,
  label,
  detail,
  hint,
  current,
  disabled,
  actions,
  title,
  onSelect,
  ...rest
}: {
  icon?: ReactNode
  /** A status in the glyph's slot (a session at work), at full strength. */
  mark?: ReactNode
  label: string
  /** A faint second line under the name. */
  detail?: ReactNode
  /** A muted word at the end, or a state mark with its word. */
  hint?: ReactNode
  current?: boolean
  disabled?: boolean
  actions?: ReactNode
  /** A tooltip that explains the row (why it cannot be picked); a cut name shows itself. */
  title?: string
  onSelect: () => void
} & Omit<ComponentProps<typeof DropdownMenuItem>, 'onSelect' | 'children' | 'disabled'>) {
  return (
    <DropdownMenuItem
      {...rest}
      disabled={disabled}
      onSelect={onSelect}
      aria-current={current ? 'page' : undefined}
      title={title}
      className={cn('group/row min-h-8 text-xs', current && ROW.chosen)}
    >
      {icon ? (
        <span className="flex size-3.5 shrink-0 items-center justify-center opacity-70">
          {icon}
        </span>
      ) : null}
      {mark ? (
        <span className="flex size-3.5 shrink-0 items-center justify-center">{mark}</span>
      ) : null}
      {detail ? (
        <span className="flex min-w-0 flex-1 flex-col">
          <RowName label={label} className="truncate" />
          <span className="flex min-w-0 items-center gap-1.5 text-2xs text-text-faint">
            {detail}
          </span>
        </span>
      ) : (
        <RowName label={label} className="min-w-0 flex-1 truncate" />
      )}
      {hint ? <span className="shrink-0 text-2xs text-text-faint">{hint}</span> : null}
      {current ? (
        <Check
          className="size-3.5 shrink-0 text-foreground"
          strokeWidth={2.25}
          aria-hidden="true"
        />
      ) : null}
      {actions}
    </DropdownMenuItem>
  )
}
