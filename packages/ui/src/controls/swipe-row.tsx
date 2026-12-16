/**
 * A row whose actions a finger slides out from its end, as a phone's own lists do (a mail
 * removed, a session ended), each a quiet glyph on the page's ground (a red one for what removes):
 * the row and its actions side by side in one strip the browser
 * scrolls and snaps (`swipe-row.css`), so the row follows the finger one to one, carries its
 * momentum and settles open or shut with no code per frame, and a vertical scroll of the list is
 * never taken. One row is open at a time: another opening, a press anywhere outside it, or Escape
 * shuts it. The swipe is never the only way: the actions are real buttons in the row's order for
 * a keyboard and a reader (focus brings them in sight), and a long press opens them too. Nothing
 * is done by the swipe itself; an action that cannot be undone asks first, where the caller asks.
 */
import type { ReactNode } from 'react'
import type { RefObject } from 'react'
import { useEffect, useRef } from 'react'

import { Icon } from '../icons/icon.tsx'
import { feelTouch } from '../lib/feel.ts'
import type { IconName } from '../lib/icon-names.ts'
import { useHold } from '../lib/use-hold.ts'

export interface SwipeAct {
  /** Its words, for a reader and a pointer's tip; the glyph is what shows. */
  readonly label: string
  readonly icon: IconName
  readonly run: () => void
  /** Red: it removes or ends something. */
  readonly danger?: boolean
}

/** The row open now, shut as another opens. */
let open: HTMLDivElement | null = null

const shut = (strip: HTMLDivElement | null): void => {
  strip?.scrollTo({ left: 0, behavior: 'smooth' })
  if (open === strip) open = null
}

/** Keeps one row open: the strip's own scroll says when it opened or shut. */
function useOneOpen(strip: RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    const node = strip.current
    if (node === null) return undefined
    const settled = () => {
      const opened = node.scrollLeft > 1
      if (opened && open !== node) {
        if (open !== null) shut(open)
        open = node
        feelTouch('choice')
      } else if (!opened && open === node) open = null
    }
    const outside = (event: PointerEvent) => {
      if (open === node && !node.contains(event.target as Node)) shut(node)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && open === node) shut(node)
    }
    node.addEventListener('scrollend', settled)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', escape)
    return () => {
      node.removeEventListener('scrollend', settled)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', escape)
      if (open === node) open = null
    }
  }, [strip])
}

export function SwipeRow(props: {
  /** The row itself: its own button or link, pressed as ever. */
  readonly children: ReactNode
  readonly acts: readonly SwipeAct[]
  /** The row's name, for the actions' group. */
  readonly label: string
}) {
  const strip = useRef<HTMLDivElement>(null)
  useOneOpen(strip)
  // A long press opens the actions too (every row's one long press): the strip slid to its end,
  // and the click its lifted finger makes is not the row's.
  const hold = useHold(() => {
    const node = strip.current
    if (node !== null) node.scrollTo({ left: node.scrollWidth, behavior: 'smooth' })
  })
  return (
    <div
      ref={strip}
      className="lx-swipe"
      {...hold.pointer}
      onContextMenu={hold.onContextMenu}
      onClickCapture={(event) => {
        if (hold.held(event)) event.stopPropagation()
      }}
    >
      <div className="lx-swipe-row">{props.children}</div>
      <div className="lx-swipe-acts" role="group" aria-label={`${props.label} actions`}>
        {props.acts.map((act) => (
          <button
            key={act.label}
            type="button"
            className="lx-swipe-act"
            aria-label={act.label}
            title={act.label}
            data-danger={act.danger || undefined}
            onClick={() => {
              shut(strip.current)
              act.run()
            }}
          >
            <Icon name={act.icon} size={20} />
          </button>
        ))}
      </div>
    </div>
  )
}
