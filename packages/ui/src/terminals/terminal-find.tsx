/**
 * A terminal's find: one row under its screen, in the editor's controls (`FIND_ROW`): the field
 * with Match Case inside it, the count, then the match above, the one below and Close. localixd
 * searches the screen and its history and counts again as output comes, so the count and the
 * marks come back on the screen (`found`); this row only says what to look for and which way to
 * step. A find starts at the newest output, so Return goes back to the match above (as ⌘G does)
 * and Shift-Return to the one below; Escape closes.
 */
import type { KeyboardEvent, MouseEvent, Ref } from 'react'
import { useState } from 'react'

import type { TerminalFindStep, TerminalFound } from '@localix-code/contracts'

import { FIND_ROW } from '../kit/classes.ts'

/** What the count says: the match it is at of how many, or that there is none. */
export function countText(found: TerminalFound | null, text: string): string {
  if (text === '' || found === null) return ''
  if (found.total === 0) return 'No results'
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

export function TerminalFind({
  found,
  step,
  close,
  field,
}: {
  readonly found: TerminalFound | null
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
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    } else if (event.key === 'Enter' && text !== '') {
      event.preventDefault()
      step({ type: event.shiftKey ? 'previous' : 'next' })
    }
  }
  const count = countText(found, text)
  return (
    <div
      role="search"
      className="lx-tty-find"
      aria-label="Find in the terminal"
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
