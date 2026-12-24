/**
 * A touch sheet's heights (`touch-sheet.tsx`). Every sheet can rise to the whole screen and come
 * back: one with stops opens at its lowest share of the screen; one with none opens at the height
 * of what it holds and, when that is cut short (a long list scrolls inside it), a swipe up raises it
 * too, from the height it shows. Both follow the finger up and ease to rest; a swipe down from the
 * whole screen brings it back, a second one shuts it (vaul's own drag). The rules are
 * `lib/sheet-moves.ts`; these only read the finger and set the sheet's height.
 */
import { useEffect, useRef, useState } from 'react'

import { feelTouch } from '../lib/feel.ts'
import { fullAfter, risesPast, risingHeight, screens, stopHeight } from '../lib/sheet-moves.ts'
import { holdsMore } from '../lib/sheet-owner.ts'

type Pressed = {
  readonly clientX: number
  readonly clientY: number
  readonly target: EventTarget
  readonly currentTarget: HTMLElement
}
type Moved = {
  readonly clientX: number
  readonly clientY: number
  readonly currentTarget: HTMLElement
}

/** A finger gone further across than up or down: a page's turn under it, never the sheet's rise. */
const across = (from: { readonly x: number; readonly y: number }, now: Moved): boolean =>
  Math.abs(now.clientX - from.x) > Math.abs(now.clientY - from.y)

/** Whether a finger came down on a part that keeps its own drags (`data-vaul-no-drag`). */
const keepsDrags = (target: EventTarget): boolean =>
  target instanceof Element && target.closest('[data-vaul-no-drag]') !== null

/** Whether the sheet eases its height (no ease under Reduce Motion: it is there at once). */
const eases = (sheet: HTMLElement): boolean =>
  (sheet.ownerDocument.defaultView?.getComputedStyle(sheet).transitionDuration ?? '0s')
    .split(',')
    .some((part) => Number.parseFloat(part) > 0)

/**
 * The height a sheet with no stops is given: none at rest (what it holds), the whole screen once
 * raised, and the height it showed while it eases back down to it.
 */
function useFitHeight(open: boolean) {
  const [height, setHeight] = useState<string | undefined>(undefined)
  useEffect(() => {
    if (open) setHeight(undefined)
  }, [open])
  const lower = (sheet: HTMLElement, to: string): void => {
    if (!eases(sheet)) return setHeight(undefined)
    setHeight(to)
    // Its own height's ease ends it, not a row's inside it.
    const done = (event: TransitionEvent): void => {
      if (event.target !== sheet || event.propertyName !== 'height') return
      sheet.removeEventListener('transitionend', done)
      setHeight(undefined)
    }
    sheet.addEventListener('transitionend', done)
  }
  return { height, setHeight, lower }
}

/**
 * The height a sheet with no stops would take of itself, and whether it would then show all it
 * holds: read with its own height taken off for a moment, before the frame is drawn.
 */
function measureOwn(sheet: HTMLElement): { readonly height: number; readonly fits: boolean } {
  const kept = sheet.style.height
  const grown = sheet.hasAttribute('data-grown')
  sheet.style.removeProperty('height')
  sheet.removeAttribute('data-grown')
  const height = Math.round(sheet.getBoundingClientRect().height)
  const fits = !holdsMore(sheet)
  sheet.style.height = kept
  if (grown) sheet.setAttribute('data-grown', '')
  return { height, fits }
}

/**
 * A raised sheet with no stops whose content changed (another page of it, a list that shrank)
 * and now fits its first height comes back down to it: a short list never stands on a whole
 * screen because the page before it was long. Raising it again is the person's.
 */
function useComesDown(
  sheet: HTMLElement | null,
  raised: boolean,
  down: (sheet: HTMLElement, to: string) => void,
): void {
  const act = useRef(down)
  act.current = down
  useEffect(() => {
    if (!sheet || !raised) return undefined
    const watch = new MutationObserver(() => {
      const own = measureOwn(sheet)
      if (own.fits) act.current(sheet, `${own.height}px`)
    })
    watch.observe(sheet, { childList: true, subtree: true })
    return () => watch.disconnect()
  }, [sheet, raised])
}

/**
 * A sheet's heights: with stops (`[0.55, 1]`), its lowest share and the whole screen; with none,
 * what it holds and the whole screen. While it can rise the sheet carries `data-can-rise`, so a
 * swipe up on its list raises it before the list scrolls; while it has a height of its own it
 * carries `data-grown`, so its list fills it.
 */
export function useStops(
  stops: readonly number[] | undefined,
  open: boolean,
  node: HTMLElement | null,
) {
  const [full, setFull] = useState(false)
  const fit = useFitHeight(open)
  const start = useRef<{ readonly x: number; readonly y: number } | null>(null)
  const risen = useRef(false)
  const measured = useRef('0px')
  useEffect(() => {
    if (open) setFull(false)
  }, [open])
  const share = stops?.[0]
  const fixed = share === undefined ? null : screens(share)
  const lowest = (): string => fixed ?? measured.current
  const height = fixed === null ? fit.height : stopHeight(fixed, full)
  useComesDown(node, fixed === null && full, (sheet, to) => {
    setFull(false)
    fit.lower(sheet, to)
  })
  const settle = (sheet: HTMLElement, next: boolean): void => {
    delete sheet.dataset['rising']
    if (fixed !== null) {
      sheet.style.height = stopHeight(fixed, next)
      return
    }
    if (next) fit.setHeight('100dvh')
    else if (full || sheet.style.height !== '') fit.lower(sheet, measured.current)
  }
  return {
    content: {
      ...(fixed === null ? { 'data-grows': '' } : { 'data-stops': '' }),
      ...(fixed !== null && !full ? { 'data-can-rise': '' } : {}),
      ...(height === undefined ? {} : { 'data-grown': '' }),
      onPointerDown: (event: Pressed) => {
        const sheet = event.currentTarget
        risen.current = false
        // A part that keeps its drags (a terminal's screen) never raises the sheet either.
        start.current = keepsDrags(event.target) ? null : { x: event.clientX, y: event.clientY }
        if (fixed !== null || full) return
        // A sheet that shows all it holds has nothing to rise for.
        if (holdsMore(sheet)) {
          measured.current = `${Math.round(sheet.getBoundingClientRect().height)}px`
          sheet.dataset['canRise'] = ''
        } else {
          start.current = null
          delete sheet.dataset['canRise']
        }
      },
      // A sheet follows the finger up as it rises, so it is the sheet that moves under the finger
      // and not its list or the page behind.
      onPointerMove: (event: Moved) => {
        const from = start.current
        if (from === null || full) return
        const up = from.y - event.clientY
        const sheet = event.currentTarget
        if (sheet.dataset['rising'] === undefined && across(from, event)) return
        if (up > 0) {
          sheet.dataset['rising'] = ''
          sheet.dataset['grown'] = ''
        }
        sheet.style.height = risingHeight(lowest(), up)
        const past = risesPast(up)
        if (past && !risen.current) feelTouch('threshold')
        risen.current = past
      },
      onPointerCancel: (event: Moved) => {
        start.current = null
        settle(event.currentTarget, full)
      },
      onPointerUp: (event: Moved) => {
        const from = start.current
        start.current = null
        const stays = from === null || across(from, event)
        const next = stays ? full : fullAfter(full, event.clientY - from.y)
        settle(event.currentTarget, next)
        setFull(next)
      },
    },
    height,
  }
}
