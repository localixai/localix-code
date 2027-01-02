/**
 * A choice made by small pictures of what each comes to, side by side, the one in use in a ring that glides to it: the colour mode, and where the shelf of the small
 * window stands. One stop of the Tab key, as a group of choices is: the arrows go through it and choose.
 */
import type { KeyboardEvent, ReactNode } from 'react'
import { useId, useRef } from 'react'

import { feelTouch } from '../lib/feel.ts'
import { ChosenMark } from '../motion/chosen-mark.tsx'

const STEP: { readonly [key: string]: number | undefined } = {
  ArrowDown: 1,
  ArrowRight: 1,
  ArrowUp: -1,
  ArrowLeft: -1,
}

export interface PictureChoiceProps<T extends string> {
  /** What is chosen, for who does not see the pictures. */
  readonly label: string
  readonly value: T
  readonly choices: readonly {
    readonly id: T
    readonly name: string
    readonly draws: ReactNode
  }[]
  readonly set: (id: T) => void
}

export function PictureChoice<T extends string>(props: PictureChoiceProps<T>) {
  const { label, value, choices, set } = props
  const place = useRef<HTMLSpanElement>(null)
  const group = useId()
  const choose = (id: T): void => {
    if (id !== value) feelTouch('choice')
    set(id)
  }
  const keys = (event: KeyboardEvent): void => {
    const step = STEP[event.key]
    if (step === undefined) return
    event.preventDefault()
    const at = choices.findIndex(({ id }) => id === value)
    const next = choices.at((at + step) % choices.length)
    if (next === undefined) return
    choose(next.id)
    place.current?.querySelector<HTMLElement>(`[data-choice='${next.id}']`)?.focus()
  }
  return (
    <span ref={place} className="lx-modes" role="radiogroup" aria-label={label}>
      {choices.map(({ id, name, draws }) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={id === value}
          aria-label={name}
          title={name}
          className="lx-mode"
          data-choice={id}
          tabIndex={id === value ? 0 : -1}
          onKeyDown={keys}
          onClick={() => choose(id)}
        >
          <span className="lx-mode-in">{draws}</span>
          {id === value ? <ChosenMark group={group} className="lx-mode-ring" /> : null}
        </button>
      ))}
    </span>
  )
}
