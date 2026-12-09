/**
 * The parts Settings is drawn from: a section (its name over a card of rows), a row (an icon, a
 * label, what it holds, and a chevron or a control at its end), a switch, and a choice of a few
 * (a segmented control). Every choice is felt in the hand (`haptics.ts`): a segment ticks, a
 * switch taps.
 */
import { ChevronRight } from 'lucide-react'
import type { ComponentType, ReactNode } from 'react'

import { feel } from './haptics.ts'
import { PRESS } from './kit/shared/lib/kit.ts'
import { ProgressBar } from './local-steps.tsx'
import { cn } from './kit/shared/lib/utils.ts'

export type Glyph = ComponentType<{ className?: string }>

export function Section(props: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="phone-settings-title">{props.title}</h3>
      <div className="phone-settings-group">{props.children}</div>
    </section>
  )
}

const ROW = 'phone-settings-row'

function RowBody(props: {
  readonly icon: Glyph
  readonly label: string
  readonly detail?: string | undefined
  readonly end?: ReactNode
}) {
  const { icon: Icon, label, detail, end } = props
  return (
    <>
      <Icon className="size-[22px] shrink-0 stroke-[1.5] text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[16px] [overflow-wrap:anywhere]">{label}</span>
        {detail ? (
          <span className="text-[13px] [overflow-wrap:anywhere] text-muted-foreground">
            {detail}
          </span>
        ) : null}
      </span>
      {end}
    </>
  )
}

/** A row that opens something (a chevron at its end), or only says something. */
export function Row(props: {
  readonly icon: Glyph
  readonly label: string
  readonly detail?: string
  readonly onSelect?: () => void
}) {
  const { onSelect, ...body } = props
  if (!onSelect) {
    return (
      <div className={ROW}>
        <RowBody {...body} />
      </div>
    )
  }
  return (
    <button type="button" className={cn(ROW, PRESS.row)} onClick={onSelect}>
      <RowBody {...body} end={<ChevronRight className="size-4 shrink-0 text-muted-foreground" />} />
    </button>
  )
}

/** The one action a row may end with: a word on a quiet button, the error's colour when it removes. */
export interface RowAction {
  readonly label: string
  readonly run: () => void
  readonly danger?: boolean
}

/**
 * A row that says what a thing is and where it is, with one action at its end (Download, Cancel,
 * Remove) and, while something runs, a thin bar along its foot that fills by the share done
 * (`share`; a quiet stripe while it is not known).
 */
export function ActionRow(props: {
  readonly icon: Glyph
  readonly label: string
  readonly detail?: string
  readonly action?: RowAction | null
  readonly share?: number | null
  readonly busy?: boolean
}) {
  const { icon, label, detail, action, share = null, busy = false } = props
  const end = action ? (
    <button
      type="button"
      className={cn('phone-row-action', PRESS.row)}
      data-danger={action.danger ? '' : undefined}
      onClick={action.run}
    >
      {action.label}
    </button>
  ) : null
  return (
    <div className="phone-action-row">
      <div className={ROW}>
        <RowBody icon={icon} label={label} detail={detail} end={end} />
      </div>
      {busy ? <ProgressBar share={share} label={label} /> : null}
    </div>
  )
}

/** A row whose end is a switch; the whole row turns it. */
export function SwitchRow(props: {
  readonly icon: Glyph
  readonly label: string
  readonly detail?: string
  readonly on: boolean
  readonly turn: (on: boolean) => void
}) {
  const { on, turn, ...body } = props
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className={cn(ROW, PRESS.row)}
      onClick={() => {
        turn(!on)
        feel('toggle')
      }}
    >
      <RowBody {...body} end={<span className="phone-switch" data-on={on ? '' : undefined} />} />
    </button>
  )
}

/** A choice of a few, side by side; each option may be drawn as it would look. */
export function Segmented<T extends string>(props: {
  readonly label: string
  readonly options: readonly {
    readonly value: T
    readonly label: string
    readonly style?: object
  }[]
  readonly value: T
  readonly choose: (value: T) => void
}) {
  return (
    <div role="radiogroup" aria-label={props.label} className="phone-segmented">
      {props.options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === props.value}
          style={option.style}
          onClick={() => {
            // The one already chosen changes nothing, and nothing is felt.
            if (option.value === props.value) return
            props.choose(option.value)
            feel('choice')
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
