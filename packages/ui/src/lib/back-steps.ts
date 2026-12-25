/**
 * What the system's Back does now, in one order (TERM-171): a step inside the layer on top (the
 * page of a page tab goes back in its own history), else that layer shuts, else what stands on the
 * window's ground offers its own way up (an open chat leads to the list it is one of), else the
 * page's history, else nothing is left and the app steps behind the others. The list reached from
 * a chat by Back is where the app is left from: Back would otherwise go round between the two.
 *
 * The host asks before the gesture ends, not only at its end: with nothing left it hands Back to
 * the system, which shows where letting go leads (`watchBack`).
 */
import { useEffect, useRef } from 'react'

/** What is open over the page and shuts on Back, newest last: the side over the panes among them,
 *  which stands under every menu and dialog. */
const BACK_LAYERS =
  '.lx-side-over, .lx-popover, .lx-dialog, [role="dialog"][aria-modal="true"]:not(.lx-nav-drawer)'

export type BackAct =
  /** A step of the top layer's own, which stays open. */
  | { readonly kind: 'inside'; readonly run: () => void }
  | { readonly kind: 'layer' }
  /** From an open chat to the list. */
  | { readonly kind: 'list'; readonly run: () => void }
  | { readonly kind: 'history' }
  | { readonly kind: 'leave' }

/** Nothing is left to go back to. */
const LEAVE: BackAct = { kind: 'leave' }

interface Inside {
  readonly node: () => Element | null
  readonly run: () => void
}

const insides = new Set<Inside>()
const lists = new Set<() => void>()
const ends = new Set<object>()
const listeners = new Set<() => void>()

const tell = (): void => {
  for (const listener of listeners) listener()
}

/** Keeps `one` in `set` until the returned call, those who watch told of both. */
function kept<T>(set: Set<T>, one: T): () => void {
  set.add(one)
  tell()
  return () => {
    set.delete(one)
    tell()
  }
}

/** Offers a step of its own to the layer that holds `node`, until the returned call. */
export const offerInside = (node: () => Element | null, run: () => void): (() => void) =>
  kept(insides, { node, run })

/** Offers the way from the ground to the list, until the returned call. */
export const offerList = (run: () => void): (() => void) => kept(lists, run)

/** Says the app is left from here, whatever the history holds, until the returned call. */
export const endHere = (): (() => void) => kept(ends, {})

/** The layer on top of the page; undefined for none. */
export const topLayer = (): HTMLElement | undefined =>
  [...document.querySelectorAll<HTMLElement>(BACK_LAYERS)].at(-1)

/** What Back does now, the page's `history` holding a step back or not. */
export function backNow(history: boolean): BackAct {
  const top = topLayer()
  if (top !== undefined) {
    const inside = [...insides].findLast((one) => {
      const node = one.node()
      return node !== null && top.contains(node)
    })
    return inside ? { kind: 'inside', run: inside.run } : { kind: 'layer' }
  }
  if (ends.size > 0) return LEAVE
  const list = [...lists].at(-1)
  if (list !== undefined) return { kind: 'list', run: list }
  return history ? { kind: 'history' } : LEAVE
}

/** Whether Back leaves the app now. */
export const backLeaves = (history: boolean): boolean => backNow(history) === LEAVE

/** Calls `heard` once what Back does may have changed; the returned call stops it. */
export function watchBack(heard: () => void): () => void {
  listeners.add(heard)
  return () => listeners.delete(heard)
}

/** Tells those who watch that a layer opened or shut, once it is in the page or out of it. */
export function useBackLayer(open: boolean): void {
  const was = useRef(false)
  useEffect(() => {
    if (open === was.current) return undefined
    was.current = open
    tell()
    return undefined
  }, [open])
  useEffect(() => () => tell(), [])
}
