//! A new chat before its first message: the lab's mark, and under it what to start with, a row
//! each in the order `start-items.ts` gives, as the window with no tab offers its first commands:
//! the picture, the words, the keys at the trailing side in the quiet ink. ↑ and ↓ move between
//! the rows and Return presses one. While the draft holds anything the rows step back: quieter,
//! and out of the Tab order. Centred in the reading column.
import React, { memo, type KeyboardEvent } from 'react'
import mark from './mark.svg' with { type: 'text' }
import { Icon } from './primitives'
import type { StartItem } from './start-items'

const steps: Readonly<Record<string, number | undefined>> = { ArrowDown: 1, ArrowUp: -1 }

/** ↑ and ↓ move the focus between the rows; the button's own Return presses the one focused. */
function move(event: KeyboardEvent<HTMLUListElement>) {
  const step = steps[event.key]
  if (!step) return
  const rows = [...event.currentTarget.querySelectorAll('button')]
  const at = document.activeElement instanceof HTMLButtonElement ? rows.indexOf(document.activeElement) : -1
  rows[Math.max(0, Math.min(rows.length - 1, at + step))]?.focus()
  event.preventDefault()
}

/** The start page's rows, whether they step back, and what pressing one does. */
export interface StartProps {
  readonly items: readonly StartItem[]
  readonly quiet: boolean
  readonly run: (id: StartItem['id'], anchor: HTMLButtonElement) => void
}

export const Start = memo(function Start({ items, quiet, run }: StartProps) {
  return <div className="start">
    {/* The lab's mark, its file as it is (`mark.svg`); a picture, so it says nothing. */}
    <span className="start-mark" aria-hidden="true" dangerouslySetInnerHTML={{ __html: mark }} />
    <ul className="start-rows" aria-label="Start With" data-quiet={quiet ? '' : undefined} onKeyDown={move}>
      {items.map((item) => <li key={item.id}>
        <button type="button" className="start-row" tabIndex={quiet ? -1 : 0}
          aria-haspopup={item.id === 'history' ? 'menu' : undefined}
          aria-keyshortcuts={item.keys || undefined} onClick={(event) => run(item.id, event.currentTarget)}>
          <Icon name={item.icon} />
          <span className="label">{item.label}</span>
          {item.keys && <kbd>{item.keys}</kbd>}
        </button>
      </li>)}
    </ul>
  </div>
})
