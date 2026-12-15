/**
 * The browser's Back on a phone: each layer the person opens over the chat (the drawer, a
 * document's page) is one step of the tab's history, so Back, the system's gesture and a page's
 * ‹ close the top one, and what shut by itself (a pick in the drawer) gives its step back. The
 * history holds only how deep the person is (`depth` in its state); the layers are the
 * workspace's. Nothing is pushed in the window's layout, whose layers are side by side.
 */
import { useEffect, useRef } from 'react'

/** A layer over the chat: whether it is open, and how Back shuts it. */
export interface BackLayer {
  readonly open: boolean
  readonly close: () => void
}

/** How deep the history entry `state` says the person is; 0 for one that is not ours. */
export function depthOf(state: unknown): number {
  if (typeof state !== 'object' || state === null) return 0
  const depth = (state as Record<string, unknown>)['lxDepth']
  return typeof depth === 'number' && Number.isInteger(depth) && depth > 0 ? depth : 0
}

/** The layers Back shuts, from the top, when the history goes back from `open` to `to` deep. */
export function shutBy(layers: readonly BackLayer[], to: number): BackLayer[] {
  const open = layers.filter((layer) => layer.open)
  return open.slice(Math.max(0, to)).toReversed()
}

/** Keeps the tab's history as deep as the open `layers` (bottom first), while `on`. */
export function usePhoneBack(on: boolean, layers: readonly BackLayer[]): void {
  const latest = useRef(layers)
  latest.current = layers
  const depth = useRef(depthOf(globalThis.history?.state))
  // A step back the page took itself: its popstate is no person's Back.
  const going = useRef(0)
  const wanted = on ? layers.filter((layer) => layer.open).length : 0
  // Read after every render, not only as the count changes: Back may shut one layer and open
  // another in its place (a page back into the drawer it came from), which keeps the count but
  // leaves the history a step short.
  useEffect(() => {
    const history = globalThis.history
    if (history === undefined) return
    if (wanted > depth.current) {
      for (let next = depth.current + 1; next <= wanted; next += 1)
        history.pushState({ ...history.state, lxDepth: next }, '')
      depth.current = wanted
    } else if (wanted < depth.current && depthOf(history.state) === depth.current) {
      going.current += 1
      history.go(wanted - depth.current)
      depth.current = wanted
    }
  })
  useEffect(() => {
    const back = () => {
      const to = depthOf(globalThis.history.state)
      if (going.current > 0) {
        going.current -= 1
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
