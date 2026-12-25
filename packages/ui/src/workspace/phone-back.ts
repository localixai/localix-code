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
/**
 * How deep the step back under way leads (`history.go(-n)`, asked for as a layer shut by itself);
 * null with none. The page's, not a drawing's: the workspace may be drawn anew before it arrives.
 */
let target: number | null = null
/** The history the step was asked of: a page that is no more (a test's) leaves no step to wait for. */
let steppedIn: unknown = null
/** The event such a step arrived by. */
let arrivedBy: Event | null = null

/** Whether `event` is the arrival of the layers' own step back, whoever hears it first: browsers
 *  do not agree on the order (Chrome tells a window's listeners as they were added). */
export const phoneSteppedBack = (event: Event): boolean => stepping() || arrivedBy === event

/** Whether a step back of the page's own is under way. */
function stepping(): boolean {
  if (target !== null && steppedIn !== globalThis.history) target = null
  return target !== null
}

/**
 * The page's own step arrived, whether or not a workspace is drawn to hear it: heard here alone, so
 * that no step is left waited for, which would take the person's next Back for its own.
 */
function stepped(event: Event): void {
  if (target === null) return
  const to = depthOf(globalThis.history.state)
  if (to > target) return globalThis.history.go(target - to)
  target = null
  arrivedBy = event
  removeEventListener('popstate', stepped)
  // A load begun now is not stopped by the step.
  leave()
}

/** Goes back to `to` deep from `from`, by the page's own hand. */
function stepBack(from: number, to: number): void {
  target = to
  steppedIn = globalThis.history
  addEventListener('popstate', stepped)
  globalThis.history.go(to - from)
}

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
  const wanted = on ? layers.filter((layer) => layer.open).length : 0
  // Read after every render, not only as the count changes: Back may shut one layer and open
  // another in its place (a page back into the drawer it came from), which keeps the count but
  // leaves the history a step short.
  useEffect(() => {
    const history = globalThis.history
    if (history === undefined) return
    // The entry stood on says how deep the person is, unless a step of the page's own is under
    // way: another owner's entry (the route's) stands at none of these layers.
    if (!stepping()) depth.current = depthOf(history.state)
    if (wanted > depth.current) {
      target = null
      for (let next = depth.current + 1; next <= wanted; next += 1)
        history.pushState({ ...history.state, ...depthMark(next) }, '')
      depth.current = wanted
    } else if (wanted < depth.current) {
      // One step at a time: layers that shut while it is under way (a dialog, then the drawer)
      // only lead it deeper.
      if (target !== null) {
        target = Math.min(target, wanted)
      } else {
        const actual = depthOf(history.state)
        if (actual > wanted) {
          stepBack(actual, wanted)
        }
      }
      depth.current = wanted
    }
    // No step back was asked for: nothing can stop a load, so what waited leaves now.
    if (!stepping()) leave()
  })
  useEffect(() => {
    const back = (event: Event) => {
      const to = depthOf(globalThis.history.state)
      // The page's own step (`stepped`), whichever of the two hears it first.
      if (phoneSteppedBack(event)) {
        depth.current = to
        return
      }
      const shut = shutBy(latest.current, to)
      depth.current = to
      for (const layer of shut) layer.close()
    }
    addEventListener('popstate', back)
    return () => removeEventListener('popstate', back)
  }, [])
}
