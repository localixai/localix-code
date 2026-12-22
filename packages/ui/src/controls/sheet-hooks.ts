/**
 * The touch sheet's hands (`touch-sheet.tsx`; its heights are `sheet-stops.ts`): the release that
 * shuts it on a flick and is felt where letting go would shut it, and the gate that gives a drag
 * to the sheet or to the list under it. The rules are `lib/sheet-moves.ts` and
 * `lib/sheet-owner.ts`; these only read the finger.
 */
import { useEffect, useRef } from 'react'

import { feelTouch } from '../lib/feel.ts'
import type { Sample } from '../lib/fling.ts'
import { track } from '../lib/fling.ts'
import { flicksShut, shutsAt } from '../lib/sheet-moves.ts'
import { DECIDE_PX, sheetTakesDrag } from '../lib/sheet-owner.ts'

interface Dragged {
  readonly pageY: number
  readonly timeStamp: number
}

/**
 * vaul's `onDrag` and `onRelease` for a sheet from the bottom: the hand feels the moment letting
 * go would shut it (once each time the drag passes that point), and a drag that ends in a flick
 * toward the edge shuts it even where vaul, reading the speed over the whole drag, would put it
 * back.
 */
export function useRelease(close: () => void) {
  const drag = useRef<{ past: boolean; samples: Sample[] }>({ past: false, samples: [] })
  return {
    onDrag: (event: Dragged, share: number): void => {
      const now = drag.current
      const past = shutsAt(share)
      if (past && !now.past) feelTouch('threshold')
      now.past = past
      now.samples = track(now.samples, { at: event.timeStamp, x: event.pageY })
    },
    onRelease: (event: Dragged, open: boolean): void => {
      const samples = track(drag.current.samples, { at: event.timeStamp, x: event.pageY })
      drag.current = { past: false, samples: [] }
      if (open && flicksShut(samples, 1)) close()
    },
  }
}

/**
 * vaul moves a sheet on pointer events, and the browser cancels those the moment it starts a
 * native scroll: a drag that begins on a list would scroll the list and never reach vaul. This
 * gate decides once per touch who owns it (`sheetTakesDrag`): the sheet's drags are kept from the
 * browser (`preventDefault`) so vaul follows the finger; anything else (a scroll, a sideways
 * swipe, a field) is left to the browser.
 */
export function useDragOwner(sheet: HTMLElement | null): void {
  useEffect(() => {
    if (!sheet) return undefined
    let start: { x: number; y: number; target: Element } | null = null
    let owned: boolean | null = null
    const begin = (event: TouchEvent): void => {
      const touch = event.touches[0]
      const single = event.touches.length === 1 && touch && event.target instanceof Element
      start = single ? { x: touch.clientX, y: touch.clientY, target: event.target } : null
      owned = null
    }
    const move = (event: TouchEvent): void => {
      const touch = event.touches[0]
      if (!start || !touch) return
      if (owned === null) {
        const dx = touch.clientX - start.x
        const dy = touch.clientY - start.y
        if (Math.max(Math.abs(dx), Math.abs(dy)) < DECIDE_PX) return
        owned = sheetTakesDrag({ target: start.target, sheet, dx, dy })
      }
      if (owned && event.cancelable) event.preventDefault()
    }
    const end = (): void => {
      start = null
      owned = null
    }
    sheet.addEventListener('touchstart', begin, { passive: true })
    sheet.addEventListener('touchmove', move, { passive: false })
    sheet.addEventListener('touchend', end, { passive: true })
    sheet.addEventListener('touchcancel', end, { passive: true })
    return () => {
      sheet.removeEventListener('touchstart', begin)
      sheet.removeEventListener('touchmove', move)
      sheet.removeEventListener('touchend', end)
      sheet.removeEventListener('touchcancel', end)
    }
  }, [sheet])
}

/**
 * One finger moves a sheet: the first. Its library and its heights read every pointer alike, so a
 * second finger's place would throw the sheet between the two; from the moment a second is down
 * the sheet stands, until all are lifted.
 */
export function useOneFinger(sheet: HTMLElement | null): void {
  useEffect(() => {
    if (!sheet) return undefined
    let many = false
    const down = (event: PointerEvent): void => {
      many = !event.isPrimary
      if (many) event.stopPropagation()
    }
    const move = (event: PointerEvent): void => {
      if (many) event.stopPropagation()
    }
    const up = (event: PointerEvent): void => {
      if (!event.isPrimary) event.stopPropagation()
    }
    sheet.addEventListener('pointerdown', down)
    sheet.addEventListener('pointermove', move)
    sheet.addEventListener('pointerup', up)
    sheet.addEventListener('pointercancel', up)
    return () => {
      sheet.removeEventListener('pointerdown', down)
      sheet.removeEventListener('pointermove', move)
      sheet.removeEventListener('pointerup', up)
      sheet.removeEventListener('pointercancel', up)
    }
  }, [sheet])
}

/**
 * A sheet that opens is a choice the hand feels; one already open as the page starts (a server
 * being set up) is no touch of the person's.
 */
export function useFeelOpening(open: boolean): void {
  const before = useRef(open)
  useEffect(() => {
    if (open && !before.current) feelTouch('choice')
    before.current = open
  }, [open])
}

/**
 * Whether the Escape now being pressed was pressed over a dialog above the sheet: read as the key
 * reaches the window, before any layer answers it, since the dialog shuts on that same key and is
 * gone by the time the sheet's own answer comes. A dialog's Escape is the dialog's alone.
 */
export function useEscapeOverDialog(open: boolean): () => boolean {
  const over = useRef(false)
  useEffect(() => {
    if (!open) return undefined
    const read = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') over.current = document.querySelector('.lx-dialog') !== null
    }
    window.addEventListener('keydown', read, true)
    return () => window.removeEventListener('keydown', read, true)
  }, [open])
  return () => over.current
}

/**
 * A selection made in a sheet (a word of a file held to copy) goes with the sheet as it shuts:
 * left behind, the phone keeps its copy bar up over the next sheet, and a selection there would
 * keep that sheet from following the finger down.
 */
export function useLetGoOfSelection(open: boolean, sheet: HTMLElement | null): void {
  useEffect(() => {
    if (open || sheet === null) return
    const selection = globalThis.getSelection?.()
    const anchor = selection?.anchorNode ?? null
    if (anchor !== null && sheet.contains(anchor)) selection?.removeAllRanges()
  }, [open, sheet])
}
