/**
 * A row of a few choices, one of them on: a field's choice in a form (`radiogroup`), or the views
 * of a panel (`tablist`, as the web's side switches Sessions, Files and Git). The arrows move the
 * choice along the row, as a group of radios or tabs does. A choice may carry a count of what it
 * holds, quieter after its name (the palette's scopes while something is typed). The chosen one
 * stands on a mark that glides to a choice a pointer made (a shared layout, `MOTION.settle`) and
 * jumps to one the keys made, since moving between choices by the keys is too frequent to move
 * (docs/ui.md "Frequent things don't animate"); under Reduce Motion it jumps too.
 */
import type { KeyboardEvent } from 'react'
import { useId, useRef, useState } from 'react'

import { feelTouch } from '../lib/feel.ts'
import { ChosenMark } from '../motion/chosen-mark.tsx'

export interface SegmentedProps<T extends string> {
  readonly label: string
  readonly choices: readonly {
    readonly value: T
    readonly label: string
    readonly count?: number | undefined
  }[]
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
  // One mark per row: its id names it for the shared layout.
  const mark = useId()
  const [byPointer, setByPointer] = useState(false)
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (choices.length === 0) return
    let targetIndex: number | null = null
    if (event.key === 'Home') targetIndex = 0
    else if (event.key === 'End') targetIndex = choices.length - 1
    else {
      const step = STEP[event.key]
      if (step === undefined) return
      const at = Math.max(
        0,
        choices.findIndex((choice) => choice.value === value),
      )
      targetIndex = (at + step + choices.length) % choices.length
    }
    setByPointer(false)
    event.preventDefault()
    const next = choices[targetIndex]
    if (next) pick(next.value)
    buttons.current[targetIndex]?.focus()
  }
  return (
    <div
      id={props.id}
      className="lx-segmented"
      data-stretch={props.stretch ? '' : undefined}
      role={role}
      aria-label={props.label}
      onKeyDown={onKeyDown}
      onPointerDown={() => setByPointer(true)}
    >
      {choices.map((choice, index) => {
        const on = choice.value === value
        return (
          <button
            key={choice.value}
            ref={(node) => {
              buttons.current[index] = node
            }}
            type="button"
            role={tabs ? 'tab' : 'radio'}
            aria-selected={tabs ? on : undefined}
            aria-checked={tabs ? undefined : on}
            tabIndex={on || (value === null && choice === choices[0]) ? 0 : -1}
            className="lx-segment"
            onClick={() => {
              if (!on) feelTouch('choice')
              pick(choice.value)
            }}
          >
            {on ? <ChosenMark group={mark} className="lx-segment-mark" still={!byPointer} /> : null}
            <span className="lx-segment-words">
              {choice.label}
              {choice.count === undefined ? null : (
                <span className="lx-segment-count" data-none={choice.count === 0 || undefined}>
                  {choice.count}
                </span>
              )}
            </span>
          </button>
        )
      })}
    </div>
  )
}
