/**
 * Where a page's native view stands: the rectangle of its slot in the window, told to the platform
 * as it moves or resizes (a split dragged, the side folded), once a frame at most, each with a
 * revision that grows, so a late one is dropped. A native view lies over everything the page draws:
 * where the platform can, it is cut where something stands over the slot (`page-layers.ts`), else
 * the view is hidden meanwhile, as it is while the slot is out of sight (its tab behind another),
 * and the page keeps running behind it. A layer that holds the
 * slot (the sheet a page opens in on a phone) is the page's own place, not over it, and neither is
 * a sheet that one rose over. Its
 * place is where the layout put it: columns that glide there are waited for by nobody, since a view
 * told a place on the way stood there once the glide was over. A sheet that rises is followed while
 * its own motion runs.
 */
import type { RefObject } from 'react'
import { useEffect } from 'react'

import { glidingBy, onLayout } from '../motion/glide.ts'
import { layersOver, pageUnder, WAITS } from './page-layers.ts'
import type { PagePlace, WebPages } from './web-pages.ts'

/** A motion begun is followed from its first frame; one over is looked at where it left. */
const MOTIONS = ['transitionrun', 'transitionend', 'animationstart', 'animationend']

/** Whether what holds `slot` is moving now, but for a glide, whose end is known already
 *  (`glidingBy`). Asked of the animations themselves: one a script plays ends with no event. */
const moving = (slot: Element): boolean =>
  (document.getAnimations?.() ?? []).some(({ effect, id, playState }) => {
    if (playState !== 'running' || id.startsWith('lx-glide')) return false
    if (!(effect instanceof KeyframeEffect) || effect.getComputedTiming().endTime === Infinity)
      return false
    return effect.target?.contains(slot) ?? false
  })

/** The slot's place, or null while it is out of sight, or covered where the page is not cut. */
function placeOf(slot: Element, cuts: boolean): PagePlace | null {
  const box = slot.getBoundingClientRect()
  const gliding = glidingBy(slot)
  if (box.width < 1 || box.height < 1) return null
  // Its tab behind another may keep its room and only be unseen.
  if (getComputedStyle(slot).visibility === 'hidden') return null
  if (!cuts && layersOver(slot, WAITS).length > 0) return null
  const place = {
    x: box.left - gliding.x,
    y: box.top - gliding.y,
    width: box.width,
    height: box.height,
  }
  return cuts ? { ...place, ...pageUnder(slot) } : place
}

/** How many frames a layer over a page is looked at once more after it last moved: it comes with a
 *  motion of its own, which begins a frame after it does. */
const SETTLED = 3

const placers = new Set<() => void>()

/** Something over a page was moved by its own hand: the pages are cut anew at once, with it. */
export function placeAgain(): void {
  for (const tell of placers) tell()
}

/** The last revision told of any page. One count for all: the platform drops a place older than the
 *  one it has, and a page goes from slot to slot (a phone unfolded, its sheet's page then a tab's),
 *  so a count of the slot's own would start under the last slot's and never be heard. It starts at
 *  the time, over any the window counted before it was loaded anew. */
let revision = Date.now()

/** The slot each page's view stands on: a slot the page has left hides nothing. */
const standing = new Map<string, Element>()

/** Tells the platform where page `id` stands for `slot`; hidden only by the slot it stands on. */
function put(pages: WebPages, id: string, slot: Element, place: PagePlace | null): void {
  if (place !== null) standing.set(id, slot)
  else if ((standing.get(id) ?? slot) !== slot) return
  else standing.delete(id)
  revision += 1
  pages.place(id, place, revision)
}

/** Keeps page `id`'s native view on `slot` while `shown`. */
export function usePagePlace(
  pages: WebPages | null,
  id: string,
  slot: RefObject<HTMLElement | null>,
  shown: boolean,
): void {
  useEffect(() => {
    const at = slot.current
    if (pages === null || at === null) return undefined
    let frame: number | null = null
    // The place last told: an unchanged one is not told again, as the chat streams beside it.
    let told: string | null = null
    let looks = 0
    const tell = () => {
      if (frame !== null) cancelAnimationFrame(frame)
      frame = null
      // Followed for as long as it moves, and once more where it came to rest.
      if (moving(at)) soon()
      const now = shown ? placeOf(at, pages.over !== undefined) : null
      const key = JSON.stringify(now)
      if (key !== told) looks = (now?.cuts?.length ?? 0) > 0 ? SETTLED : 0
      else if (looks > 0) looks -= 1
      if (looks > 0) soon()
      if (key === told) return
      told = key
      put(pages, id, at, now)
    }
    const soon = () => {
      frame ??= requestAnimationFrame(tell)
    }
    placers.add(tell)
    const sized = new ResizeObserver(soon)
    sized.observe(at)
    // An overlay comes and goes as nodes do; the window's own moves are resizes and scrolls.
    const layers = new MutationObserver(soon)
    layers.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['inert', 'aria-modal', 'hidden'],
    })
    addEventListener('resize', soon)
    const stop = onLayout(soon)
    // A motion of what holds the slot, or of what is in it; any other moves nothing of it.
    const moved = ({ target }: Event) => {
      if (target instanceof Node && (target.contains(at) || at.contains(target))) soon()
    }
    for (const each of MOTIONS) document.addEventListener(each, moved, true)
    soon()
    return () => {
      placers.delete(tell)
      sized.disconnect()
      layers.disconnect()
      removeEventListener('resize', soon)
      stop()
      for (const each of MOTIONS) document.removeEventListener(each, moved, true)
      if (frame !== null) cancelAnimationFrame(frame)
      put(pages, id, at, null)
    }
  }, [pages, id, slot, shown])
}
