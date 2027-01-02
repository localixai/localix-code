/**
 * The pointer over what stands beside the shelf (`shelf.tsx`), and gone from all of it, by where things are in the page: the chat there is drawn by another
 * part of the ui (`small-window/spot/spot-window.tsx`, `useHeld`), and by that the pointer would be told to have left the shelf as it comes to the chat. What is
 * under the pointer may be drawn anew while an agent works, and then nobody says that it was left: what the pointer comes to next says it.
 */
import type { RefObject } from 'react'
import { useEffect, useRef } from 'react'

import { PANE } from './shelf-pane.tsx'

const isIn = (at: EventTarget | null, place: Element | null): boolean =>
  at instanceof Node && place?.contains(at) === true

interface Acts {
  readonly enters: () => void
  readonly leaves: () => void
}

export function useHand(box: RefObject<HTMLElement | null>, acts: Acts): void {
  const latest = useRef(acts)
  latest.current = acts
  useEffect(() => {
    const shelf = box.current
    const pane = shelf?.querySelector(PANE) ?? null
    const page = shelf?.ownerDocument
    let isAt = false
    // Words are selected past the edge of it: it is left once the button is up.
    const goes = (to: EventTarget | null, buttons: number) => {
      if (!isAt || buttons > 0 || isIn(to, shelf)) return
      isAt = false
      latest.current.leaves()
    }
    const over = ({ target, relatedTarget, buttons }: PointerEvent) => {
      if (!isIn(target, shelf)) return goes(target, buttons)
      isAt = true
      if (isIn(target, pane) && !isIn(relatedTarget, pane)) latest.current.enters()
    }
    const out = ({ relatedTarget, buttons }: PointerEvent) => goes(relatedTarget, buttons)
    const up = ({ target }: PointerEvent) => goes(target, 0)
    page?.addEventListener('pointerover', over)
    page?.addEventListener('pointerout', out)
    page?.addEventListener('pointerup', up)
    return () => {
      page?.removeEventListener('pointerover', over)
      page?.removeEventListener('pointerout', out)
      page?.removeEventListener('pointerup', up)
    }
  }, [box])
}
