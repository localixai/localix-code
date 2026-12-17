/**
 * The button held to confirm, for an act a press is too easy for (removing a machine, deleting):
 * held (the pointer, or Space or Return), it fills from its left edge over `--lx-duration-hold`;
 * let go early, the fill goes back and nothing happens; held to the end, the button gives one
 * small pulse, its words give way to a check that draws itself and what was done, and `confirm`
 * is called once. Only the fill's transform moves; it is
 * the hold's own measure, so it runs under Reduce Motion too, where the words change unmoved. The
 * end is the fill's own transition ending, never a timer.
 */
import type { KeyboardEvent, TransitionEvent } from 'react'
import { useState } from 'react'

import { feelTouch } from '../lib/feel.ts'
import { DrawnCheck } from './drawn-check.tsx'

const HOLD_KEYS = new Set([' ', 'Enter'])

export function HoldButton(props: {
  /** The act while it waits: `Hold to Remove`. */
  readonly children: string
  /** What was done, once held to the end: `Removed`. */
  readonly done: string
  /** `danger` for what cannot be undone; the fill takes its colour. */
  readonly look?: 'danger' | 'ink'
  readonly disabled?: boolean
  readonly confirm: () => void
}) {
  const [holding, setHolding] = useState(false)
  const [done, setDone] = useState(false)
  const off = done || props.disabled === true
  const hold = () => {
    if (off) return
    feelTouch('threshold')
    setHolding(true)
  }
  const release = () => setHolding(false)
  const filled = (event: TransitionEvent<HTMLSpanElement>) => {
    if (!holding || off || event.propertyName !== 'transform') return
    setHolding(false)
    setDone(true)
    feelTouch('done')
    props.confirm()
  }
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!HOLD_KEYS.has(event.key)) return
    event.preventDefault()
    if (!event.repeat) hold()
  }
  const onKeyUp = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (HOLD_KEYS.has(event.key)) release()
  }
  const look = props.look ?? 'danger'
  return (
    <button
      type="button"
      className={`lx-button lx-button-quiet lx-hold lx-hold-${look}`}
      data-holding={holding ? '' : undefined}
      data-done={done ? '' : undefined}
      disabled={props.disabled}
      aria-disabled={off || undefined}
      onPointerDown={(event) => {
        if (off) return
        event.currentTarget.setPointerCapture(event.pointerId)
        hold()
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onBlur={release}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
    >
      <span className="lx-hold-fill" aria-hidden="true" onTransitionEnd={filled} />
      {/* Keyed, so the done words rise in as they take the act's place. */}
      <span key={done ? 'done' : 'act'} className="lx-hold-label" aria-live="polite">
        {done ? <DrawnCheck /> : null}
        {done ? props.done : props.children}
      </span>
    </button>
  )
}
