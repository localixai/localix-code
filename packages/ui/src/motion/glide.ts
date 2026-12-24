/**
 * The window's views moved by a layout, as the person sees them move (docs/ui.md "Motion"): a
 * layout puts each view where it goes at once; what is drawn of a view that moved goes there from
 * where it stood by the layout's spring, on its place alone (`transform`), never its size on the
 * way, so what it holds keeps its place and is cut at the window's edge. A view that comes into
 * sight opens from the edge of the row it lies on (the side from the left, the chat from the right)
 * as it fades in; one inside fades in where it is; either only where a view beside it made room, so
 * a tab brought in front shows at once. A new layout takes the views on from where they are drawn.
 * Under Reduce Motion nothing travels: a view that comes fades in, and the rest stand where they
 * go.
 *
 * The views that glide carry `data-glide`; one that clips what it holds at its edge
 * (`data-glide="inner"`, the centre's column) stands where the layout put it and what it holds
 * travels inside it, cut at its edge, so it never draws over the column beside it. The row under
 * `useGlide` watches their sizes, so a
 * column shown or hidden, a pane split or closed moves its neighbours. Nothing glides while an
 * edge is held (it follows the pointer), as the window itself is resized, or at the first layout.
 * The timings are the tokens' (`--lx-spring`, `--lx-t-settle`, `--lx-t-in`, `--lx-t-fade`).
 */
import type { RefObject } from 'react'
import { useEffect } from 'react'

import { resizeHeld } from '../lib/held-resize.ts'

/** A view's place in the view it lies in, as the layout put it: across, down, wide, tall. */
export interface Laid {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

/** How a view is drawn as the layout's change starts: offset from where it goes, and faded in. */
export interface Glide {
  readonly x: number
  readonly y: number
  readonly fade: boolean
}

/** Less than half a point is no move. */
const STILL = 0.5

/**
 * How view `now` glides, drawn at `was` before the layout (null: it was not in sight), in a view
 * `within` wide; null when it stays where it is.
 */
export function glideOf(
  was: Laid | null,
  now: Laid,
  within: number,
  reduced: boolean,
): Glide | null {
  if (was === null) {
    if (reduced) return { x: 0, y: 0, fade: true }
    if (now.x <= STILL) return { x: -now.w, y: 0, fade: true }
    if (now.x + now.w >= within - STILL) return { x: now.w, y: 0, fade: true }
    return { x: 0, y: 0, fade: true }
  }
  const x = was.x - now.x
  const y = was.y - now.y
  if (reduced || (Math.abs(x) < STILL && Math.abs(y) < STILL)) return null
  return { x, y, fade: false }
}

/** `el`'s place in the nearest glided view above it, else in `root`; and that view's width. */
function laidIn(
  el: HTMLElement,
  root: HTMLElement,
): { laid: Laid; within: number; holder: Element } {
  let x = 0
  let y = 0
  let at: HTMLElement | null = el
  let parent: Element | null = null
  while (at !== null && at !== root) {
    x += at.offsetLeft
    y += at.offsetTop
    const next: Element | null = at.offsetParent
    parent = next
    if (next === null || next === root || (next as HTMLElement).dataset['glide'] !== undefined)
      break
    at = next as HTMLElement
  }
  const holder = parent instanceof HTMLElement ? parent : root
  return {
    laid: { x, y, w: el.offsetWidth, h: el.offsetHeight },
    within: holder.offsetWidth,
    holder,
  }
}

/** A token's duration in ms, as the sheet writes it (`250ms`, `.25s`). */
function ms(style: CSSStyleDeclaration, token: string, fallback: number): number {
  const value = style.getPropertyValue(token).trim()
  const number = Number.parseFloat(value)
  if (Number.isNaN(number)) return fallback
  return value.endsWith('ms') ? number : number * 1000
}

/** What travels of a glided view: what it holds where it cuts it at its edge, else itself. */
function movedOf(view: HTMLElement): HTMLElement {
  const inner = view.dataset['glide'] === 'inner' ? view.firstElementChild : null
  return inner instanceof HTMLElement ? inner : view
}

/** Where `el` is drawn now, off its laid place, by the glide it plays. */
function drawnOffset(el: HTMLElement): { x: number; y: number } {
  const transform = getComputedStyle(el).transform
  if (transform === '' || transform === 'none') return { x: 0, y: 0 }
  const matrix = new DOMMatrixReadOnly(transform)
  return { x: matrix.m41, y: matrix.m42 }
}

const GLIDE = 'lx-glide'

/** How far `el` is drawn from where the layout put it, by the glides of what holds it: a native
 *  view stands where its column goes, never on the way there (`web/page-place.ts`). */
export function glidingBy(el: Element): { readonly x: number; readonly y: number } {
  let [x, y] = [0, 0]
  for (let at = el.parentElement; at !== null; at = at.parentElement) {
    if (!at.getAnimations?.().some(({ id }) => id === GLIDE)) continue
    const off = drawnOffset(at)
    x += off.x
    y += off.y
  }
  return { x, y }
}

const laidOut = new Set<() => void>()

/** Calls `heard` after each layout of the views that glide, a move that changes no size too. */
export function onLayout(heard: () => void): () => void {
  laidOut.add(heard)
  return () => laidOut.delete(heard)
}

/** Plays `glide` on `el`, the one it played before let go of from where it is drawn now. */
function play(el: HTMLElement, glide: Glide, reduced: boolean): void {
  const style = getComputedStyle(document.documentElement)
  for (const running of el.getAnimations()) {
    if (running.id === GLIDE || running.id === 'lx-glide-in') running.cancel()
  }
  if (glide.x !== 0 || glide.y !== 0) {
    el.animate([{ transform: `translate(${glide.x}px, ${glide.y}px)` }, { transform: 'none' }], {
      duration: ms(style, '--lx-t-settle', 250),
      easing: style.getPropertyValue('--lx-spring').trim() || 'ease-out',
      id: GLIDE,
    })
  }
  if (glide.fade) {
    el.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: reduced ? ms(style, '--lx-t-fade', 150) : ms(style, '--lx-t-in', 100),
      easing: 'linear',
      id: 'lx-glide-in',
    })
  }
}

/** A view as this pass found it: its place, the view it lies in and that view's width. */
interface Found {
  readonly view: HTMLElement
  readonly laid: Laid
  readonly holder: Element
  readonly within: number
}

const resizedFrom = (was: Laid | undefined, now: Laid): boolean =>
  was !== undefined && (Math.abs(was.w - now.w) >= STILL || Math.abs(was.h - now.h) >= STILL)

/**
 * One pass over the views after a layout: each that moved glides from where it is drawn; one that
 * came glides in only where a view beside it changed size to make room (a column shown, a pane
 * split), so a tab brought in front shows at once. Answers the places to remember.
 */
function glided(found: readonly Found[], known: ReadonlyMap<HTMLElement, Laid>, reduced: boolean) {
  const roomMade = new Set(
    found.filter((each) => resizedFrom(known.get(each.view), each.laid)).map((each) => each.holder),
  )
  for (const { view, laid, holder, within } of found) {
    const was = known.get(view)
    if (was === undefined && !roomMade.has(holder)) continue
    const offset = was === undefined ? null : drawnOffset(movedOf(view))
    const drawn =
      was === undefined || offset === null
        ? null
        : { ...was, x: was.x + offset.x, y: was.y + offset.y }
    const glide = glideOf(drawn, laid, within, reduced)
    if (glide !== null) play(movedOf(view), glide, reduced)
  }
  return new Map(found.map((each) => [each.view, each.laid]))
}

/** Glides the views marked `data-glide` under `root` as layouts move them; off while `off`. */
export function useGlide(root: RefObject<HTMLElement | null>, off: boolean): void {
  useEffect(() => {
    const row = root.current
    if (row === null || off || typeof ResizeObserver === 'undefined') return undefined
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
    const observed = new Set<HTMLElement>()
    let known = new Map<HTMLElement, Laid>()
    let size = { w: row.offsetWidth, h: row.offsetHeight }
    let seeded = false
    const observer = new ResizeObserver(() => {
      const resized = row.offsetWidth !== size.w || row.offsetHeight !== size.h
      size = { w: row.offsetWidth, h: row.offsetHeight }
      const current = new Set<HTMLElement>()
      const found: Found[] = []
      for (const view of row.querySelectorAll<HTMLElement>('[data-glide]')) {
        current.add(view)
        if (!observed.has(view)) {
          observed.add(view)
          observer.observe(view)
        }
        const { laid, within, holder } = laidIn(view, row)
        // A view laid out to nothing (hidden) is out of sight: shown again, it comes.
        if (laid.w > 0 && laid.h > 0) found.push({ view, laid, holder, within })
      }
      for (const view of observed) {
        if (current.has(view)) continue
        observer.unobserve(view)
        observed.delete(view)
      }
      const still = !seeded || resized || resizeHeld()
      known = still
        ? new Map(found.map((each) => [each.view, each.laid]))
        : glided(found, known, reduce.matches)
      seeded = true
      for (const heard of laidOut) heard()
    })
    observer.observe(row)
    return () => {
      observed.clear()
      observer.disconnect()
    }
  }, [root, off])
}
