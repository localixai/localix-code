/**
 * A row of a few choices, one of them on: a field's choice in a form (`radiogroup`), or the views
 * of a panel (`tablist`, as the web's side switches Sessions, Files and Git). The arrows move the
 * choice along the row, as a group of radios or tabs does.
 */
import type { KeyboardEvent } from 'react'

export interface SegmentedProps<T extends string> {
  readonly label: string
  readonly choices: readonly { readonly value: T; readonly label: string }[]
  readonly value: T | null
  readonly pick: (value: T) => void
  /** A row of tabs over panels, or a group of radios in a form. */
  readonly role?: 'tablist' | 'radiogroup'
  /** The row takes its container's width, each choice an equal part. */
  readonly stretch?: boolean
  readonly id?: string
}

const STEP: Readonly<Record<string, number>> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
}

export function Segmented<T extends string>(props: SegmentedProps<T>) {
  const { choices, value, pick, role = 'radiogroup' } = props
  const tabs = role === 'tablist'
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = STEP[event.key]
    if (step === undefined || choices.length === 0) return
    event.preventDefault()
    const at = Math.max(
      0,
      choices.findIndex((choice) => choice.value === value),
    )
    const next = choices[(at + step + choices.length) % choices.length]
    if (next) pick(next.value)
    const row = event.currentTarget
    requestAnimationFrame(() => row.querySelector<HTMLElement>('[tabindex="0"]')?.focus())
  }
  return (
    <div
      id={props.id}
      className="lx-segmented"
      data-stretch={props.stretch ? '' : undefined}
      role={role}
      aria-label={props.label}
      onKeyDown={onKeyDown}
    >
      {choices.map((choice) => {
        const on = choice.value === value
        return (
          <button
            key={choice.value}
            type="button"
            role={tabs ? 'tab' : 'radio'}
            aria-selected={tabs ? on : undefined}
            aria-checked={tabs ? undefined : on}
            tabIndex={on || (value === null && choice === choices[0]) ? 0 : -1}
            className="lx-segment"
            onClick={() => pick(choice.value)}
          >
            {choice.label}
          </button>
        )
      })}
    </div>
  )
}
