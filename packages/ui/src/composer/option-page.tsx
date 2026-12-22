/**
 * One page of the agent's options in place of its rows (the same box, so nothing moves): a header
 * "← Mode" that goes back (in a finger's sheet the sheet's own head names the page and goes back,
 * `sheet-stack.tsx`), a sentence where the page has one, then the choices, each with what it is
 * under its name, two lines at most, the current one lit. An agent's own description is written
 * for a model and runs long: the whole of it is the row's tooltip.
 * ↑↓ move, Enter picks, ← or Escape go back without picking. `OptionPage` is a select setting's
 * values; Remote Access's page (`remote-page.tsx`) is its acts.
 */
import type { OptionView, SessionId } from '@localix-code/contracts'
import type { KeyboardEvent } from 'react'
import { useEffect, useRef, useState } from 'react'

import { useSheetStack } from '../controls/sheet-stack.tsx'
import { useHost } from '../host.tsx'
import { Codicon } from '../icons/icon.tsx'
import { valuesOf } from './agent-rows.tsx'

type Select = Extract<OptionView, { kind: 'select' }>

/** One row of a page: its name, its line, and whether it is the one in use. */
export interface Choice {
  readonly id: string
  readonly name: string
  readonly line?: string | null
  readonly checked?: boolean
}

export interface ChoicePageProps {
  readonly title: string
  /** What the page is about, over its rows. */
  readonly said?: string
  readonly choices: readonly Choice[]
  readonly pick: (id: string) => void
  readonly back: () => void
}

const MOVES: Readonly<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1 }

export function ChoicePage({ title, said, choices, pick, back }: ChoicePageProps) {
  const box = useRef<HTMLDivElement>(null)
  const headed = useSheetStack() !== null
  const [active, setActive] = useState(() =>
    Math.max(
      0,
      choices.findIndex((choice) => choice.checked === true),
    ),
  )
  useEffect(() => box.current?.focus({ preventScroll: true }), [])
  const pickAt = (index: number) => {
    const choice = choices[index]
    if (choice) pick(choice.id)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    const move = MOVES[event.key]
    if (move !== undefined)
      setActive((now) => Math.max(0, Math.min(choices.length - 1, now + move)))
    else if (event.key === 'Enter') pickAt(active)
    else if (event.key === 'Escape' || event.key === 'ArrowLeft') back()
    else return
    event.preventDefault()
    event.stopPropagation()
  }
  return (
    <div
      ref={box}
      className="lx-option-page"
      tabIndex={-1}
      role="listbox"
      aria-label={title}
      onKeyDown={onKeyDown}
    >
      {headed ? null : (
        <button
          type="button"
          tabIndex={-1}
          className="lx-option-back"
          onMouseDown={(event) => event.preventDefault()}
          onClick={back}
        >
          <Codicon name="arrow-left" size={14} />
          <span>{title}</span>
        </button>
      )}
      {said === undefined ? null : <p className="lx-menu-said">{said}</p>}
      <div className="lx-option-values">
        {choices.map((choice, index) => (
          <div
            key={choice.id}
            role="option"
            aria-selected={choice.checked === true}
            className="lx-model-row"
            data-active={index === active ? '' : undefined}
            data-selected={choice.checked === true ? '' : undefined}
            data-two={choice.line ? '' : undefined}
            title={choice.line ?? undefined}
            onMouseMove={() => (index === active ? undefined : setActive(index))}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => pickAt(index)}
          >
            {choice.line ? (
              <span className="lx-choice-words">
                <span className="lx-model-name">{choice.name}</span>
                <span className="lx-model-desc">{choice.line}</span>
              </span>
            ) : (
              <span className="lx-model-name">{choice.name}</span>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

export interface OptionPageProps {
  readonly session: SessionId
  readonly option: Select
  readonly back: () => void
}

/** A select setting's values: a pick sends it at once and goes back. */
export function OptionPage({ session, option, back }: OptionPageProps) {
  const host = useHost()
  const choices = valuesOf(option).map((value) => ({
    id: value.value,
    name: value.name,
    line: value.description,
    checked: value.value === option.value,
  }))
  const pick = (id: string) => {
    if (id !== option.value) host.post({ type: 'option', session, option: option.id, value: id })
    back()
  }
  return <ChoicePage title={option.name} choices={choices} pick={pick} back={back} />
}
