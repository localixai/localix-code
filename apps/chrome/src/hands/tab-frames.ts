/**
 * The frames of other sites in a tab: which they are, where each sits in the page around it, and
 * their pages read by probes of their own, which Chrome lets the extension put there as it does
 * into the page. A frame of the page's own site is read by the page's probe.
 */
import type { FrameRead, Snapshot, SnapshotAsk } from '@localix-code/hands'
import { readSnapshot } from '@localix-code/hands'

import type { ProbeLink } from './probe-link.ts'

/** A frame of another site: Chrome's id, and its place at each level from the page down. */
export interface TabFrame {
  readonly id: number
  readonly path: readonly number[]
}

/** The most frames read in one page, the largest first: a page of adverts has dozens. */
const MOST = 6

/** The least a frame is on screen to be read, in CSS pixels. */
const LEAST = { width: 60, height: 24 }

/** Runs in each window of the tab: its place in the windows around it, and its size; null for the
 *  page itself, and for a frame its parent's own scripts can read. Self-contained, as Chrome
 *  serializes it. */
function placeInPage(): { path: number[]; width: number; height: number } | null {
  if (window === window.top) return null
  try {
    if (window.frameElement !== null) return null
  } catch {
    // A frame of another site may not ask.
  }
  const path: number[] = []
  for (let at: Window = window; at !== at.parent; at = at.parent) {
    let place = -1
    for (let i = 0; i < at.parent.length; i++) if (at.parent[i] === at) place = i
    path.unshift(place)
  }
  return { path, width: innerWidth, height: innerHeight }
}

/** The frames of other sites in tab `tab` that a person can see, the largest first. */
export async function framesOf(tab: number): Promise<readonly TabFrame[]> {
  const found = await chrome.scripting.executeScript({
    target: { tabId: tab, allFrames: true },
    world: 'ISOLATED',
    injectImmediately: true,
    func: placeInPage,
  })
  return found
    .flatMap(({ frameId, result }) => (result ? [{ id: frameId, ...result }] : []))
    .filter(
      ({ width, height, path }) =>
        width >= LEAST.width && height >= LEAST.height && !path.includes(-1),
    )
    .toSorted((a, b) => b.width * b.height - a.width * a.height)
    .slice(0, MOST)
    .map(({ id, path }) => ({ id, path }))
}

/** The pages of `frames` that sit in the page itself, each read by its own probe; one that does
 *  not answer is left out. */
export async function readFrames(
  link: ProbeLink,
  tab: number,
  { frames, ask }: { readonly frames: readonly TabFrame[]; readonly ask: SnapshotAsk | undefined },
): Promise<readonly FrameRead[]> {
  const read = frames.map(async ({ id, path }): Promise<FrameRead | null> => {
    const [place] = path
    if (place === undefined || path.length > 1) return null
    const page: Snapshot | null = await link
      .call(tab, 'snapshot', ask ?? null, id)
      .then(readSnapshot, () => null)
    return page === null ? null : { id, place, page }
  })
  return (await Promise.all(read)).filter((one) => one !== null)
}
