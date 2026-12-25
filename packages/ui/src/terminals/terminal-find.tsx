/**
 * A terminal's find: one row under its screen, in the editor's controls (`FIND_ROW`): the field
 * with Match Case inside it, the count, then the match above, the one below and Close. localixd
 * searches the screen and its history and counts again as output comes, so the count and the
 * marks come back on the screen (`found`); this row only says what to look for and which way to
 * step. A find starts at the newest output, so Return goes back to the match above (as ⌘G does)
 * and Shift-Return to the one below; Escape closes. The chat's find is the same row over the
 * conversation (`session/chat-find-row.tsx`), read from the top: there Return goes to the match
 * below.
 */
import type { KeyboardEvent, MouseEvent, Ref } from 'react'
import { useState } from 'react'

import type { TerminalFindStep, TerminalFound } from '@localix-code/contracts'

import { FIND_ROW } from '../kit/classes.ts'

/** What the count says: the match it is at of how many, or that there is none. */
export function countText(
  found: Pick<TerminalFound, 'at' | 'total'> | null,
  text: string,
  none = 'No results',
): string {
  if (text === '' || found === null) return ''
  if (found.total === 0) return none
  return found.at === 0 ? `${found.total}` : `${found.at} of ${found.total}`
}

/** The step a query is: an empty field ends the find, so no marks stay over the screen. */
const queryStep = (text: string, matchCase: boolean): TerminalFindStep =>
  text === '' ? { type: 'close' } : { type: 'query', text, case: matchCase }

// A press keeps the caret in the field.
const keep = (event: MouseEvent) => event.preventDefault()

function Glyph({
  name,
  label,
  className,
  press,
  pressed,
}: {
  readonly name: string
  readonly label: string
  readonly className: string
  readonly press: () => void
  readonly pressed?: boolean
}) {
  return (
    <button
      type="button"
      className={className}
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      onMouseDown={keep}
      onClick={press}
    >
      <span className={`lx-icon codicon codicon-${name}`} aria-hidden="true" />
    </button>
  )
}

/** The row's own keys: Escape closes, Return and Shift-Return step the way `returnGoes` says. */
const rowKeys =
  (row: {
    readonly text: string
    readonly returnGoes: 'above' | 'below'
    readonly step: (step: TerminalFindStep) => void
    readonly close: () => void
  }) =>
  (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      row.close()
    } else if (event.key === 'Enter' && row.text !== '') {
      event.preventDefault()
      const above = event.shiftKey === (row.returnGoes === 'below')
      row.step({ type: above ? 'next' : 'previous' })
    }
  }

export function TerminalFind({
  found,
  step,
  close,
  field,
  label = 'Find in the terminal',
  returnGoes = 'above',
  place = 'under',
  none,
}: {
  readonly found: Pick<TerminalFound, 'at' | 'total'> | null
  /** Its name for assistive tools. */
  readonly label?: string
  /** Where Return goes: to the match above (`next`, a terminal's newest first) or below. */
  readonly returnGoes?: 'above' | 'below'
  /** Under what it finds in (a terminal's screen) or over it (the conversation). */
  readonly place?: 'under' | 'over'
  /** Said where nothing is found, while that is not all there is to look through. */
  readonly none?: string | undefined
  /** A step of the find, sent to the daemon. */
  readonly step: (step: TerminalFindStep) => void
  /** The row closes: the find ends and the keys go back to the terminal. */
  readonly close: () => void
  readonly field?: Ref<HTMLInputElement>
}) {
  const [text, setText] = useState('')
  const [matchCase, setMatchCase] = useState(false)
  const ask = (next: string, folded: boolean) => {
    setText(next)
    setMatchCase(folded)
    step(queryStep(next, folded))
  }
  const onKeyDown = rowKeys({ text, returnGoes, step, close })
  const count = countText(found, text, none)
  return (
    <div
      role="search"
      className="lx-tty-find"
      data-place={place === 'over' ? 'over' : undefined}
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      <div className={FIND_ROW.field}>
        <input
          ref={field}
          className={FIND_ROW.input}
          placeholder="Find"
          aria-label="Find"
          value={text}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          onChange={(event) => ask(event.target.value, matchCase)}
        />
        <Glyph
          name="case-sensitive"
          label="Match Case"
          className={FIND_ROW.toggle}
          pressed={matchCase}
          press={() => ask(text, !matchCase)}
        />
      </div>
      <output className="lx-tty-find-count" aria-live="polite">
        {count}
      </output>
      <Glyph
        name="arrow-up"
        label="Match Above"
        className={FIND_ROW.button}
        press={() => text !== '' && step({ type: 'next' })}
      />
      <Glyph
        name="arrow-down"
        label="Match Below"
        className={FIND_ROW.button}
        press={() => text !== '' && step({ type: 'previous' })}
      />
      <Glyph name="close" label="Close" className={FIND_ROW.button} press={close} />
    </div>
  )
}
