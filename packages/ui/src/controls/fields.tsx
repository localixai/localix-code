/**
 * The fields a person types or picks in, beside the plain text field (`.lx-input`): each is one
 * component, so every place draws it alike and none writes its markup by hand. All of them stand
 * in the field's one frame (`controls.css`): one height, one hairline, one corner, one focus.
 * `SearchField`: its glyph, then the words; Escape clears what was typed before anything around
 * it hears the key, and an empty one lets the key through. `PickField`: the system's own pop-up
 * with the kit's chevron. `Stepper`: a number moved by one between its least and its most.
 */
import type { Ref } from 'react'

import { Icon } from '../icons/icon.tsx'
import { cn } from '../kit/cn.ts'

export function SearchField(props: {
  readonly query: string
  readonly set: (query: string) => void
  /** Its name for assistive tools, and its hint where `hint` gives no other. */
  readonly label: string
  readonly hint?: string
  readonly field?: Ref<HTMLInputElement> | undefined
  /** A place's own class beside the field's (its width in that place). */
  readonly className?: string
}) {
  const { query, set } = props
  return (
    <label className={cn('lx-search', props.className)}>
      <Icon name="search" />
      <input
        ref={props.field}
        type="search"
        value={query}
        placeholder={props.hint ?? props.label}
        aria-label={props.label}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => set(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || query === '') return
          event.stopPropagation()
          set('')
        }}
      />
    </label>
  )
}

/** Choices as a pop-up takes them: each its key and its words. */
export type Choices = readonly (readonly [string, string])[]

export function PickField(props: {
  readonly value: string
  readonly choices: Choices
  readonly set: (value: string) => void
  /** Its id, where a label outside names it; else `label` does. */
  readonly id?: string
  readonly label?: string
  /** Laid over its row unseen: the row says the value itself, and a touch anywhere opens it. */
  readonly over?: boolean
}) {
  return (
    <select
      id={props.id}
      className="lx-select"
      aria-label={props.label}
      data-over={props.over || undefined}
      value={props.value}
      onChange={(event) => props.set(event.target.value)}
    >
      {props.choices.map(([key, words]) => (
        <option key={key} value={key}>
          {words}
        </option>
      ))}
    </select>
  )
}

export function Stepper(props: {
  readonly label: string
  readonly value: number
  /** The value as it reads: "13 px". */
  readonly says: string
  readonly least: number
  readonly most: number
  readonly set: (value: number) => void
}) {
  const { value, set } = props
  return (
    <span className="lx-stepper" role="group" aria-label={props.label}>
      <button
        type="button"
        aria-label="Smaller"
        disabled={value <= props.least}
        onClick={() => set(value - 1)}
      >
        <Icon name="minus" size={12} />
      </button>
      <span aria-live="polite">{props.says}</span>
      <button
        type="button"
        aria-label="Larger"
        disabled={value >= props.most}
        onClick={() => set(value + 1)}
      >
        <Icon name="plus" size={12} />
      </button>
    </span>
  )
}
