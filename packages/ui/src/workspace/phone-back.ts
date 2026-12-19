/**
 * The browser's Back on a phone: each layer the person opens over the chat (the drawer, a
 * document's page) is one step of the tab's history (Settings and its pages are the window's
 * route's own steps, `window-router.ts`), so Back, the system's gesture and a page's
 * ‹ close the top one, and what shut by itself (a pick in the drawer) gives its step back. The
 * history holds only how deep the person is (`depth` in its state); the layers are the
 * workspace's. Nothing is pushed in the window's layout, whose layers are side by side.
 *
 * What leaves the page from a layer (another machine picked in the drawer loads the page anew)
 * waits for the layer's step back (`afterBack`): a step back under way stops a load begun before
 * it, and the pick then did nothing.
 */
import { useEffect, useRef } from 'react'

/** A layer over the chat: whether it is open, and how Back shuts it. */
export interface BackLayer {
  readonly open: boolean
  readonly close: () => void
}

/** This load of the page, which the entries it makes carry: one from before a reload is not
 *  this load's, and its depth names layers that are no longer open. */
const LOAD = Math.random().toString(36).slice(2)

/** What this load writes into an entry it makes `depth` layers deep. */
export const depthMark = (depth: number) => ({ lxDepth: depth, lxDepthLoad: LOAD })

/** How deep the history entry `state` says the person is; 0 for one this load did not make (an
 *  entry from before a reload, the window's route's own, `window-router.ts`). */
export function depthOf(state: unknown): number {
  if (typeof state !== 'object' || state === null) return 0
  const { lxDepth: depth, lxDepthLoad: load } = state as Record<string, unknown>
  if (load !== LOAD) return 0
  return typeof depth === 'number' && Number.isInteger(depth) && depth > 0 ? depth : 0
}

/** The layers Back shuts, from the top, when the history goes back from `open` to `to` deep. */
export function shutBy(layers: readonly BackLayer[], to: number): BackLayer[] {
  const open = layers.filter((layer) => layer.open)
  return open.slice(Math.max(0, to)).toReversed()
}

/** What waits for the history to settle before it leaves the page. */
const leaving: (() => void)[] = []
/** Count of programmatic `history.go(-n)` layer unwinds currently in flight across the page. */
let steppingBack = 0

/** Whether a programmatic phone-layer `history.go(-n)` unwind is currently in flight. */
export const phoneSteppingBack = (): boolean => steppingBack > 0

/** Runs what waited, in the order it was asked. */
function leave(): void {
  for (const run of leaving.splice(0)) run()
}

/**
 * Runs `run` once no step back of the page's own is under way: at once where the history holds
 * no layer of ours, else after the layers' steps have been given back (the hook below says when).
 * For what loads another page from inside a layer.
 */
export function afterBack(run: () => void): void {
  if (depthOf(globalThis.history?.state) === 0) run()
  else leaving.push(run)
}

/** Keeps the tab's history as deep as the open `layers` (bottom first), while `on`. */
export function usePhoneBack(on: boolean, layers: readonly BackLayer[]): void {
  const latest = useRef(layers)
  latest.current = layers
  const depth = useRef(depthOf(globalThis.history?.state))
  // Target depth of an in-flight programmatic unwind; null when idle. Tracking one target instead
  // of a counter guarantees rapid nested closes (e.g. Dialog then Drawer) never double-fire
  // `history.go` or leak `steppingBack` if the browser coalesces popstate events.
  const target = useRef<number | null>(null)
  const wanted = on ? layers.filter((layer) => layer.open).length : 0
  // Read after every render, not only as the count changes: Back may shut one layer and open
  // another in its place (a page back into the drawer it came from), which keeps the count but
  // leaves the history a step short.
  useEffect(() => {
    const history = globalThis.history
    if (history === undefined) return
    // The entry stood on says how deep the person is, unless a step of the page's own is under
    // way: another owner's entry (the route's) stands at none of these layers.
    if (target.current === null) depth.current = depthOf(history.state)
    if (wanted > depth.current) {
      if (target.current !== null) {
        target.current = null
        steppingBack = Math.max(0, steppingBack - 1)
      }
      for (let next = depth.current + 1; next <= wanted; next += 1)
        history.pushState({ ...history.state, ...depthMark(next) }, '')
      depth.current = wanted
    } else if (wanted < depth.current) {
      if (target.current !== null) {
        target.current = Math.min(target.current, wanted)
      } else {
        const actual = depthOf(history.state)
        if (actual > wanted) {
          target.current = wanted
          steppingBack += 1
          history.go(wanted - actual)
        }
      }
      depth.current = wanted
    }
    // No step back was asked for: nothing can stop a load, so what waited leaves now.
    if (target.current === null) leave()
  })
  useEffect(() => {
    const back = () => {
      const to = depthOf(globalThis.history.state)
      if (target.current !== null) {
        if (to > target.current) {
          globalThis.history.go(target.current - to)
          return
        }
        target.current = null
        steppingBack = Math.max(0, steppingBack - 1)
        depth.current = to
        // The page's own step back has arrived: a load begun now is not stopped by it.
        leave()
        return
      }
      const shut = shutBy(latest.current, to)
      depth.current = to
      for (const layer of shut) layer.close()
    }
    addEventListener('popstate', back)
    return () => {
      if (target.current !== null) {
        steppingBack = Math.max(0, steppingBack - 1)
        target.current = null
      }
      removeEventListener('popstate', back)
    }
  }, [])
}
