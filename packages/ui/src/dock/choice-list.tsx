/**
 * The answers to one question (`answer-rows.tsx`): a row per answer with its number, its label
 * and, under it and faint, what it means. ↑ and ↓ move the mark. One answer: a number
 * picks it. Several: a number or Space ticks the row, and the mark shows a box, not a dot. Under
 * the rows, when the form gives one, a field for an answer of the person's own.
 */
import type { FormField } from '@localix-code/contracts'

import { AnswerRows } from './answer-rows.tsx'

export interface ChoiceListProps {
  readonly field: FormField
  readonly many: boolean
  readonly picked: readonly string[]
  readonly marked: number
  readonly setMarked: (index: number) => void
  readonly pick: (value: string) => void
  /** The field for an answer of the person's own, with its text and how to change it. */
  readonly own: {
    readonly field: FormField
    readonly text: string
    readonly set: (text: string) => void
  } | null
}

/** What a key does to a list of `count` answers marked at `at`: a new mark, a pick, or nothing. */
export function choiceKey(
  key: string,
  at: number,
  count: number,
): { mark: number } | { pick: number } | null {
  if (key === 'ArrowDown') return { mark: (at + 1) % count }
  if (key === 'ArrowUp') return { mark: (at - 1 + count) % count }
  if (key === ' ') return { pick: at }
  const n = Number(key)
  if (Number.isInteger(n) && n >= 1 && n <= Math.min(count, 9)) return { pick: n - 1 }
  return null
}

export function ChoiceList(props: ChoiceListProps) {
  const { field, many, picked, marked, setMarked, pick, own } = props
  const rows = field.choices.map((choice) => ({
    id: choice.value,
    label: choice.label,
    note: choice.description,
  }))
  return (
    <>
      <AnswerRows
        label={field.title}
        rows={rows}
        role={many ? 'checkbox' : 'radio'}
        picked={picked}
        marked={marked}
        setMarked={setMarked}
        pick={pick}
      />
      {own ? (
        <input
          className="lx-input lx-choice-own"
          type="text"
          aria-label={own.field.title}
          placeholder={many ? 'Add an answer of your own…' : 'Or type your own answer…'}
          value={own.text}
          onChange={(event) => own.set(event.target.value)}
        />
      ) : null}
    </>
  )
}
