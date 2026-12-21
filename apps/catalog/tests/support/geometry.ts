/**
 * What the layout tests measure in the page, each a function the browser runs alone (so each
 * leans on nothing outside itself) over the part it is given (`#root` for a screen given a width,
 * `body` for a page or a window), returning one line per fault: where it is and by how much.
 * The rest of the checks: `geometry-shape.ts` and `geometry-rows.ts`.
 */
// The browser runs each exported function alone, so the helpers it uses must live inside it.
// oxlint-disable unicorn/consistent-function-scoping

/** Elements whose right edge is past the frame's, outside any part that scrolls or clips. */
export function sticking(scope: string): string[] {
  const frame = document.querySelector(scope)
  if (frame === null) return ['no frame']
  const right = frame.getBoundingClientRect().right
  const out: string[] = []
  for (const node of Array.from(frame.querySelectorAll('*'))) {
    const box = node.getBoundingClientRect()
    if (box.width === 0 || box.right <= right + 0.5) continue
    let parent = node.parentElement
    let clipped = false
    while (parent !== null && parent !== frame) {
      if (getComputedStyle(parent).overflowX !== 'visible') clipped = true
      parent = parent.parentElement
    }
    if (!clipped) {
      out.push(`${node.tagName.toLowerCase()}.${node.className} ${Math.round(box.right - right)}px`)
    }
  }
  return out
}

/**
 * Text cut off without saying so: an element whose own text is wider than its box with no
 * ellipsis to show that more is there, or taller than its box at all, its overflow hiding the
 * rest. A line ending in an ellipsis is the design's choice; a scroller is not cut.
 */
export function clippedText(scope: string): string[] {
  const frame = document.querySelector(scope)
  if (frame === null) return ['no frame']
  const out: string[] = []
  for (const node of Array.from(frame.querySelectorAll<HTMLElement>('*'))) {
    const own = Array.from(node.childNodes).some(
      (child) => child.nodeType === Node.TEXT_NODE && (child.textContent ?? '').trim() !== '',
    )
    if (!own || node.clientWidth === 0) continue
    const style = getComputedStyle(node)
    // Words for a screen reader alone (a one-pixel box clipped away) are hidden on purpose.
    if (node.clientWidth <= 1 && node.clientHeight <= 1) continue
    const hides = (axis: string) => axis === 'hidden' || axis === 'clip'
    const wide = node.scrollWidth > node.clientWidth + 1 && hides(style.overflowX)
    const tall = node.scrollHeight > node.clientHeight + 1 && hides(style.overflowY)
    // An ellipsis says a line goes on past the box's end; nothing says a line is cut at its
    // foot (the tails of its letters), so a tall cut is excused only by a clamp of lines.
    const clamped = style.webkitLineClamp !== 'none'
    const ellipsis = style.textOverflow === 'ellipsis' || clamped
    if ((wide && !ellipsis) || (tall && !clamped)) {
      const text = (node.textContent ?? '').trim().slice(0, 40)
      out.push(`${node.tagName.toLowerCase()}.${node.className} "${text}"`)
    }
  }
  return out
}

/**
 * Two controls a person points at, in one layer, whose visible boxes cross: one would take the
 * other's clicks.
 * A box counts only where it can be seen: cut to every ancestor that clips or scrolls, so a row
 * scrolled out of a list or folded into a closed group lies under nothing.
 */
export function overlappingControls(scope: string): string[] {
  const frame = document.querySelector(scope)
  if (frame === null) return ['no frame']
  const seen = (node: HTMLElement) => {
    const box = node.getBoundingClientRect()
    let [left, top, right, bottom] = [box.left, box.top, box.right, box.bottom]
    for (let up = node.parentElement; up !== null; up = up.parentElement) {
      const style = getComputedStyle(up)
      if (style.overflowX === 'visible' && style.overflowY === 'visible') continue
      const clip = up.getBoundingClientRect()
      left = Math.max(left, clip.left)
      top = Math.max(top, clip.top)
      right = Math.min(right, clip.right)
      bottom = Math.min(bottom, clip.bottom)
    }
    return { left, top, right, bottom }
  }
  const controls = Array.from(
    frame.querySelectorAll<HTMLElement>(
      'button, a[href], input, textarea, select, [role="button"]',
    ),
  ).filter((node) => {
    const box = seen(node)
    const style = getComputedStyle(node)
    return (
      box.right - box.left > 1 &&
      box.bottom - box.top > 1 &&
      style.visibility !== 'hidden' &&
      style.pointerEvents !== 'none' &&
      // A control in a closed fold keeps a box of its own, but nobody sees or presses it.
      node.checkVisibility()
    )
  })
  // An overlay (a dialog, a menu, a popover: anything fixed, or placed out of the flow and raised
  // over it) lies over the page by design: two controls are compared only in one layer.
  const layerOf = (node: HTMLElement): Element | null => {
    for (let up = node.parentElement; up !== null; up = up.parentElement) {
      const style = getComputedStyle(up)
      if (style.position === 'fixed') return up
      if (style.position === 'absolute' && style.zIndex !== 'auto') return up
    }
    return null
  }
  const name = (node: HTMLElement) =>
    `${node.tagName.toLowerCase()} "${(node.getAttribute('aria-label') ?? node.textContent ?? '').trim().slice(0, 30)}"`
  const out: string[] = []
  for (const [i, a] of controls.entries()) {
    for (const b of controls.slice(i + 1)) {
      if (a.contains(b) || b.contains(a) || layerOf(a) !== layerOf(b)) continue
      const p = seen(a)
      const q = seen(b)
      const x = Math.min(p.right, q.right) - Math.max(p.left, q.left)
      const y = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top)
      if (x > 1 && y > 1) out.push(`${name(a)} × ${name(b)} ${Math.round(x)}×${Math.round(y)}px`)
    }
  }
  return out
}
