/**
 * Same-origin frames a person sees as part of the page, where each sits in the top window, and
 * which of them covers the page as a modal.
 */
import { type Box, inViewport, justBelow, topAt, visible } from './seen'

// Same-origin frames a person sees as part of the page: a consent banner or an editor that a
// script wrote into an iframe without an address of its own (FastCMP, many TCF banners). Their
// controls are offered like the page's own. Cross-origin frames stay out of reach, and so do
// small ones (ad slots).
const FRAME_MIN_AREA = 0.03
// A fixed frame on top of the page covering this much of the viewport is a modal: its controls
// are offered as a dialog, the way a `[role=dialog]` banner's are.
const OVERLAY_MIN_AREA = 0.1

/** Where a frame's content sits in the top window: its viewport's corner. */
export interface Offset {
  readonly x: number
  readonly y: number
}

/** A same-origin frame the snapshot reads: its element, its document, where it sits, and whether
 *  it covers the page. */
export interface Frame extends Offset {
  readonly frame: HTMLIFrameElement | HTMLFrameElement
  readonly doc: Document
  readonly overlay: boolean
}

/** The frames of this site on screen or just below it; with `whole`, anywhere in the page. */
export function subframes(whole = false): Frame[] {
  const out: Frame[] = []
  for (const frame of document.querySelectorAll<HTMLIFrameElement | HTMLFrameElement>(
    'iframe,frame',
  )) {
    let doc: Document | null = null
    try {
      doc = frame.contentDocument
    } catch {
      continue
    }
    if (!doc?.body || !visible(frame)) continue
    const r = frame.getBoundingClientRect()
    if (
      !(whole || inViewport(r) || justBelow(r)) ||
      r.width * r.height < FRAME_MIN_AREA * innerWidth * innerHeight
    )
      continue
    out.push({
      frame,
      doc,
      x: r.left + frame.clientLeft,
      y: r.top + frame.clientTop,
      overlay: overlay(frame, r),
    })
  }
  return out
}

function overlay(frame: Element, r: Box): boolean {
  const left = Math.max(0, r.left),
    right = Math.min(innerWidth, r.right)
  const top = Math.max(0, r.top),
    bottom = Math.min(innerHeight, r.bottom)
  if (
    right <= left ||
    bottom <= top ||
    (right - left) * (bottom - top) < OVERLAY_MIN_AREA * innerWidth * innerHeight
  )
    return false
  if (topAt(document, (left + right) / 2, (top + bottom) / 2) !== frame) return false
  for (let n: Element | null = frame; n; n = n.parentElement)
    if (getComputedStyle(n).position === 'fixed') return true
  return false
}

// A box inside a frame, in the top window's coordinates.
export const shifted = (r: Box, f: Offset | null | undefined): Box =>
  f
    ? {
        left: r.left + f.x,
        right: r.right + f.x,
        top: r.top + f.y,
        bottom: r.bottom + f.y,
        width: r.width,
        height: r.height,
      }
    : r

/** A frame an element lives in, with where it sits. */
export interface Owner extends Offset {
  readonly frame: Element
}

// The frame an element lives in, as `subframes` lists it, or null for the top document.
export function frameOf(e: Element): Owner | null {
  const owner = e.ownerDocument?.defaultView?.frameElement
  if (!owner) return null
  const r = owner.getBoundingClientRect()
  return { frame: owner, x: r.left + owner.clientLeft, y: r.top + owner.clientTop }
}
