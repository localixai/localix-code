/**
 * Answers as a list the keyboard runs, for every kind of question: a row per answer with its
 * number key, its label and, under it and faint, what it means; the marked row is lit, a picked
 * one shows a filled key. `role` says whether it is one answer (radio), several (checkbox) or an
 * action each (button: a permission's options). Pointing at a row marks it. While a row has the
 * focus it moves with the mark, so the row lit is always the one Return gives.
 */
import { useEffect, useRef } from 'react'

import { Key } from '../controls/button.tsx'

interface AnswerRow {
  readonly id: string
  readonly label: string
  /** The whole answer for assistive tools, where `label` shows it shortened. */
  readonly name?: string | undefined
  readonly note?: string | null | undefined
  /** A refusal reads quieter than the rest. */
  readonly quiet?: boolean | undefined
}

export interface AnswerRowsProps {
  readonly label: string
  readonly rows: readonly AnswerRow[]
  readonly role: 'radio' | 'checkbox' | 'button'
  readonly picked: readonly string[]
  readonly marked: number
  readonly setMarked: (index: number) => void
  readonly pick: (id: string) => void
}

const GROUP = { radio: 'radiogroup', checkbox: 'group', button: 'group' } as const

export function AnswerRows(props: AnswerRowsProps) {
  const { label, rows, role, picked, marked, setMarked, pick } = props
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const row = list.current?.children[marked]
    if (list.current?.contains(document.activeElement) && row instanceof HTMLElement) row.focus()
  }, [marked])
  return (
    <div ref={list} className="lx-choices" role={GROUP[role]} aria-label={label}>
      {rows.map((row, index) => (
        <button
          key={row.id}
          type="button"
          role={role === 'button' ? undefined : role}
          aria-checked={role === 'button' ? undefined : picked.includes(row.id)}
          data-marked={index === marked || undefined}
          data-many={role === 'checkbox' || undefined}
          data-quiet={row.quiet || undefined}
          aria-label={row.name}
          className="lx-choice"
          onMouseEnter={() => setMarked(index)}
          onFocus={() => setMarked(index)}
          onClick={() => pick(row.id)}
        >
          <span className="lx-choice-key" aria-hidden="true">
            {index < 9 ? index + 1 : ''}
          </span>
          <span className="lx-choice-text">
            <span className="lx-choice-label">{row.label}</span>
            {row.note ? <span className="lx-choice-note">{row.note}</span> : null}
          </span>
          {index === marked ? <Key hint="⏎" /> : null}
        </button>
      ))}
    </div>
  )
}
