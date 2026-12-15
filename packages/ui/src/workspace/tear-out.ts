/**
 * A tab torn out of its window: a tab's drag that ends with no place taking it, let go outside the
 * window, opens in a window of its own, its work session carried with it; the window it left closes
 * it. The page reads the drag's way out itself (`dragEndOf`): a system's `dragend` reports neither
 * where it ended nor, over another program that takes anything, that nothing of ours took it. And
 * New Window (⌘N): a window with nothing carried. Opening the window is the host's (`newWindow`, a
 * browser's new window or the app's); what is carried is plain data the new window reads back
 * (`carryOf`).
 */
import type { Doc } from './docs.ts'
import { readDoc } from './docs.ts'

/** What a new window opens with: a document and the work session it was in. */
export interface Carry {
  readonly doc: Doc
  readonly session: string
}

/** How a tab's drag ended: whether this page took the drop, and where it was last seen over it. */
export interface DragEnd {
  /** One of this page's places took the drop. */
  readonly dropped: boolean
  /** The last point the drag was over the page; null when it never was. */
  readonly last: { readonly x: number; readonly y: number } | null
  /** It left the page (a `dragleave` to nothing) and did not come back over it. */
  readonly left: boolean
  readonly view: { readonly width: number; readonly height: number }
}

/** How near an edge of the view a drag is last seen when it leaves the page by that edge. */
const EDGE = 32

/**
 * Whether a tab's drag that ended so was let go outside the window: no place of this page took
 * it, it left the page, and it was last seen at an edge, on its way out. What another program does with it (the
 * Finder takes anything as a copy) does not keep the tab: a tab let go outside is torn out.
 */
export function tornOut(end: DragEnd): boolean {
  // Let go over the page itself (its bar, under the window's buttons), it stays where it was.
  if (end.dropped || !end.left || end.last === null) return false
  const { x, y } = end.last
  return x < EDGE || y < EDGE || x > end.view.width - EDGE || y > end.view.height - EDGE
}

let last: DragEnd['last'] = null
let dropped = false
let left = false
let following = false

/** Remembers each drag's last point over the page and whether the page took it. */
function follow(): void {
  if (following || typeof document === 'undefined') return
  following = true
  document.addEventListener('dragover', (event) => {
    last = { x: event.clientX, y: event.clientY }
    left = false
  })
  document.addEventListener('dragenter', () => (left = false))
  document.addEventListener('dragleave', (event) => {
    if (event.relatedTarget === null) left = true
  })
  // In the capture: the page's places stop a drop they take from going further.
  document.addEventListener('drop', () => (dropped = true), true)
}

/** A tab's drag begins: its end is read afresh (`dragEndOf`). */
export function dragBegun(): void {
  follow()
  last = null
  dropped = false
  left = false
}

/** How the drag begun last ended, as this page saw it. */
export const dragEndOf = (): DragEnd => ({
  dropped,
  last,
  left,
  view: { width: globalThis.innerWidth, height: globalThis.innerHeight },
})

/** What is carried, read back from its text; null for none or anything that does not read. */
export function carryOf(text: string | null): Carry | null {
  if (text === null || text === '') return null
  try {
    const value = JSON.parse(text) as unknown
    if (typeof value !== 'object' || value === null) return null
    const { doc, session } = value as Record<string, unknown>
    const read = readDoc(doc)
    return read !== null && typeof session === 'string' && session !== ''
      ? { doc: read, session }
      : null
  } catch {
    return null
  }
}
