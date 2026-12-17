/**
 * A short column of things to start, as the app's empty places offer them: a new chat's (with
 * its glyphs and keycaps) and the empty window's (its words and the chord after them, as the
 * app's window says it). Each row is a button; ↑ and ↓ move between them, Enter presses one.
 * While the rows are on their way, their places wait as skeletons (`StartListWaiting`). In a
 * phone's window no row shows a key: a phone has no keyboard to press it on (TERM-150).
 */
import type { KeyboardEvent, ReactNode } from 'react'

import { usePhoneWindow } from '../lib/screen.ts'
import { SkeletonBar } from './skeleton.tsx'

export interface Start {
  readonly id: string
  readonly label: string
  readonly run: () => void
  /** Its glyph, before the words. */
  readonly glyph?: ReactNode
  /** Keys drawn as keycaps (`@`, `/`). */
  readonly keys?: readonly string[]
  /** A chord written out (`⌥⌘N`), faint after the words. */
  readonly chord?: string
  /** A second, fainter line under the words (a project's folder). */
  readonly detail?: string
  /** A short fact at the row's end (when it was last opened). */
  readonly aside?: string
}

const MOVES: Readonly<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1 }

/** ↑↓ move the focus between the rows; the browser's Enter presses the focused one. */
function onListKey(event: KeyboardEvent<HTMLUListElement>) {
  const move = MOVES[event.key]
  if (move === undefined) return
  const rows = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')]
  const at = rows.findIndex((row) => row === document.activeElement)
  rows[Math.max(0, Math.min(rows.length - 1, at + move))]?.focus()
  event.preventDefault()
}

function Keycaps({ keys }: { readonly keys: readonly string[] }) {
  return (
    <span className="lx-start-keys" aria-hidden="true">
      {keys.map((key) => (
        <kbd key={key} className="lx-keycap">
          {key}
        </kbd>
      ))}
    </span>
  )
}

export function StartList(props: {
  readonly label: string
  readonly starts: readonly Start[]
  /** Out of sight while the composer is typed in: kept in place, out of the keys' reach. */
  readonly quiet?: boolean
}) {
  const { quiet } = props
  const keys = !usePhoneWindow()
  return (
    <ul
      className="lx-start"
      data-quiet={quiet ? '' : undefined}
      aria-label={props.label}
      onKeyDown={onListKey}
    >
      {props.starts.map((start) => (
        <li key={start.id}>
          <button
            type="button"
            className="lx-start-row"
            data-two={start.detail === undefined ? undefined : ''}
            title={start.detail ?? start.label}
            aria-label={start.label}
            tabIndex={quiet ? -1 : 0}
            onClick={start.run}
          >
            {start.glyph ?? null}
            {start.detail === undefined ? (
              <span className="lx-start-label">{start.label}</span>
            ) : (
              <span className="lx-start-label lx-start-stack">
                <span className="lx-start-line">{start.label}</span>
                <span className="lx-start-detail">{start.detail}</span>
              </span>
            )}
            {start.aside ? <span className="lx-start-chord">{start.aside}</span> : null}
            {keys && start.keys && start.keys.length > 0 ? <Keycaps keys={start.keys} /> : null}
            {keys && start.chord ? <span className="lx-start-chord">{start.chord}</span> : null}
          </button>
        </li>
      ))}
    </ul>
  )
}

/** The rows while they are on their way: each row's own box (its glyph, its words and, where the
 *  rows have one, a second line) drawn as the kit's skeleton, so the rows take their places with
 *  nothing moving. Hidden from assistive tools: the place around says what waits. */
export function StartListWaiting(props: { readonly count: number; readonly two?: boolean }) {
  const widths = ['38%', '52%', '30%', '46%']
  return (
    <ul className="lx-start lx-waiting" data-waiting="" aria-hidden="true">
      {Array.from({ length: props.count }, (_, index) => (
        <li key={index}>
          <div className="lx-start-row" data-two={props.two ? '' : undefined}>
            <SkeletonBar width="16px" height={16} />
            <span className="lx-start-label lx-start-stack">
              <SkeletonBar width={widths[index % widths.length] ?? '40%'} height={10} />
              {props.two ? <SkeletonBar width="62%" height={8} /> : null}
            </span>
          </div>
        </li>
      ))}
    </ul>
  )
}
