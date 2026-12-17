/**
 * The shape of a control and of what it holds, measured in the page as `geometry.ts`'s checks are
 * (each a function the browser runs alone over the part it is given, one line per fault): a line
 * of text whose letters a clipping box cuts, a control whose content is off its middle, and a
 * glyph that touches or lies over the words beside it.
 */
// The browser runs each exported function alone, so the helpers it uses must live inside it.
// oxlint-disable unicorn/consistent-function-scoping

/**
 * A line of text cut by a box that clips it: the line's own height (its letters' ascent to their
 * descent) reaches past the top or the foot of an ancestor whose overflow hides, while part of the
 * line still shows. A line wholly out of the box is folded or scrolled away on purpose; a
 * scroller's lines are not cut.
 */
export function cutLetters(scope: string): string[] {
  const frame = document.querySelector(scope)
  if (frame === null) return ['no frame']
  /** The nearest ancestor that hides what passes its edge, or null under a scroller or none. */
  const clipOf = (node: Node): Element | null => {
    for (let up = node.parentElement; up !== null && up !== frame; up = up.parentElement) {
      const overflow = getComputedStyle(up).overflowY
      if (overflow === 'auto' || overflow === 'scroll') return null
      if (overflow === 'hidden' || overflow === 'clip') return up
    }
    return null
  }
  const range = document.createRange()
  /** How far the most cut line of the text passes its box, for lines that still show. */
  const cutBy = (node: Node, box: DOMRect): number => {
    range.selectNodeContents(node)
    const shown = Array.from(range.getClientRects()).filter(
      (line) => Math.min(line.bottom, box.bottom) - Math.max(line.top, box.top) > 0,
    )
    return Math.max(
      0,
      ...shown.map((line) => Math.max(box.top - line.top, line.bottom - box.bottom)),
    )
  }
  const out: string[] = []
  const walker = document.createTreeWalker(frame, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const clip = (node.textContent ?? '').trim() === '' ? null : clipOf(node)
    const box = clip?.getBoundingClientRect()
    // Words for a screen reader alone (a one-pixel box clipped away) are hidden on purpose.
    if (clip === null || box === undefined || (box.width <= 1 && box.height <= 1)) continue
    const over = cutBy(node, box)
    if (over > 0.5) {
      const text = (node.textContent ?? '').trim().slice(0, 30)
      out.push(`"${text}" in ${clip.tagName.toLowerCase()}.${clip.className} ${over.toFixed(1)}px`)
    }
  }
  return out
}

/**
 * A control whose content is off its middle: across, where it centres what it holds (a glyph
 * alone, a push button's words); down, always. What it holds is its own text and its children
 * in the flow (a fill, a mark or words for a screen reader laid over it are not), measured
 * against its box less its border and padding: to half a pixel for glyphs, to one for words.
 */
export function offCentre(scope: string): string[] {
  const frame = document.querySelector(scope)
  if (frame === null) return ['no frame']
  const px = (value: string) => Number.parseFloat(value) || 0
  const shows = (node: Element) => {
    const box = node.getBoundingClientRect()
    return box.width > 0 && box.height > 0 && getComputedStyle(node).visibility !== 'hidden'
  }
  const range = document.createRange()
  /** The boxes of what the control holds in its flow, and whether any of it is words. A child
   *  that lays out no box of its own (`display: contents`: a row's two lines made cells of the
   *  row's grid) is looked through, its own children held in its place. */
  const held = (control: Element) => {
    const parts: DOMRect[] = []
    let words = false
    const flow = (node: Element): ChildNode[] =>
      Array.from(node.childNodes).flatMap((child) =>
        child instanceof Element && getComputedStyle(child).display === 'contents'
          ? flow(child)
          : [child],
      )
    for (const child of flow(control)) {
      const text = (child.textContent ?? '').trim() !== ''
      if (child.nodeType === Node.TEXT_NODE && text) {
        range.selectNodeContents(child)
        parts.push(range.getBoundingClientRect())
        words = true
      } else if (child instanceof Element && shows(child)) {
        if (['absolute', 'fixed'].includes(getComputedStyle(child).position)) continue
        parts.push(child.getBoundingClientRect())
        words ||= text
      }
    }
    return { parts, words }
  }
  /** How far the held boxes' middle is from the control's inner middle, across and down. */
  const offset = (control: Element, parts: readonly DOMRect[], across: boolean) => {
    const style = getComputedStyle(control)
    const box = control.getBoundingClientRect()
    const top = box.top + px(style.borderTopWidth) + px(style.paddingTop)
    const bottom = box.bottom - px(style.borderBottomWidth) - px(style.paddingBottom)
    const left = box.left + px(style.borderLeftWidth) + px(style.paddingLeft)
    const right = box.right - px(style.borderRightWidth) - px(style.paddingRight)
    const middle = (a: readonly number[], b: readonly number[]) =>
      (Math.min(...a) + Math.max(...b)) / 2
    const down =
      middle(
        parts.map((p) => p.top),
        parts.map((p) => p.bottom),
      ) -
      (top + bottom) / 2
    const side =
      middle(
        parts.map((p) => p.left),
        parts.map((p) => p.right),
      ) -
      (left + right) / 2
    return { down, side: across ? side : 0 }
  }
  const centres = (style: CSSStyleDeclaration) =>
    style.justifyContent === 'center' ||
    style.justifyItems === 'center' ||
    (style.display === 'block' && style.textAlign === 'center')
  const out: string[] = []
  const controls = frame.querySelectorAll(
    'button, [role="button"], [role="tab"], [role="menuitem"], [role="menuitemradio"], [role="option"]',
  )
  for (const control of Array.from(controls)) {
    const style = getComputedStyle(control)
    if (!shows(control) || ['contents', 'inline'].includes(style.display)) continue
    const { parts, words } = held(control)
    if (parts.length === 0) continue
    const { down, side } = offset(control, parts, !words || centres(style))
    // A glyph is placed by its box alone; words by their font's ascent and descent, which the
    // browser rounds to whole pixels at the baseline: a line of words may sit up to a pixel off
    // a middle its box keeps exactly.
    const room = words ? 1 : 0.5
    if (Math.abs(down) <= room && Math.abs(side) <= room) continue
    const name = (control.getAttribute('aria-label') ?? control.textContent ?? '').trim()
    out.push(
      `${control.tagName.toLowerCase()}.${control.className} "${name.slice(0, 30)}" off by ${side.toFixed(1)}, ${down.toFixed(1)}px`,
    )
  }
  return out
}

/**
 * A glyph (a line icon, a picture, an agent's mark) that touches the words on its line or lies
 * over them: less than the smallest space step (4px) between them. A glyph is compared with the
 * words beside the wrapper that holds it alone, by the words' own lines, not their boxes.
 */
export function crowded(scope: string): string[] {
  const frame = document.querySelector(scope)
  if (frame === null) return ['no frame']
  const GLYPH = 'svg, img, .lx-icon, .lx-harness-icon'
  const range = document.createRange()
  /** A line as far as it shows: cut to each box between it and `top` that hides its overflow,
   *  across (a line ending in an ellipsis shows only to its box's end) and down (a list scrolled
   *  past its first lines hides them behind its top edge, where the row above it stands). */
  const seen = (line: DOMRect, text: Node, top: Element | null): DOMRect => {
    let [left, right, upper, lower] = [line.left, line.right, line.top, line.bottom]
    for (let up = text.parentElement; up !== null && up !== top; up = up.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(up)
      const box = up.getBoundingClientRect()
      if (overflowX !== 'visible')
        [left, right] = [Math.max(left, box.left), Math.min(right, box.right)]
      if (overflowY !== 'visible')
        [upper, lower] = [Math.max(upper, box.top), Math.min(lower, box.bottom)]
    }
    const width = lower > upper ? Math.max(0, right - left) : 0
    return new DOMRect(left, upper, width, Math.max(0, lower - upper))
  }
  /** The lines of the words a node holds: a range over an element would add its parts' boxes. */
  const linesOf = (node: Node): DOMRect[] => {
    const texts: Node[] = []
    if (node.nodeType === Node.TEXT_NODE) texts.push(node)
    const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
    for (let text = walk.nextNode(); text !== null; text = walk.nextNode()) texts.push(text)
    return texts
      .flatMap((text) => {
        range.selectNodeContents(text)
        return Array.from(range.getClientRects(), (line) => seen(line, text, node.parentElement))
      })
      .filter((line) => line.width > 0)
  }
  /** The wrapper that holds the glyph alone: the glyph, or the ancestors with no words of their own. */
  const holderOf = (glyph: Element): Element => {
    let holder = glyph
    const empty = (node: Element | null) => node !== null && (node.textContent ?? '').trim() === ''
    while (holder.parentElement !== frame && empty(holder.parentElement))
      holder = holder.parentElement ?? holder
    return holder
  }
  /** The gap from the glyph to the nearest line of words on its own line, or null for none. */
  const gapTo = (mark: DOMRect, lines: readonly DOMRect[]): number | null => {
    const beside = lines.filter(
      (line) => Math.min(line.bottom, mark.bottom) - Math.max(line.top, mark.top) > 1,
    )
    if (beside.length === 0) return null
    return Math.min(
      ...beside.map((line) => Math.max(line.left - mark.right, mark.left - line.right)),
    )
  }
  /** The faults of one glyph: each run of words beside it nearer than a step. */
  const faultsOf = (glyph: Element): string[] => {
    const mark = glyph.getBoundingClientRect()
    if (glyph.parentElement?.closest(GLYPH) || mark.width === 0 || mark.height === 0) return []
    const holder = holderOf(glyph)
    return Array.from(holder.parentElement?.childNodes ?? []).flatMap((beside) => {
      if (beside === holder) return []
      if (beside instanceof Element && getComputedStyle(beside).position === 'absolute') return []
      const gap = gapTo(mark, linesOf(beside))
      if (gap === null || gap >= 3.5) return []
      const text = (beside.textContent ?? '').trim().slice(0, 30)
      return [
        `${holder.tagName.toLowerCase()}.${holder.className} by "${text}" ${gap.toFixed(1)}px`,
      ]
    })
  }
  return Array.from(frame.querySelectorAll(GLYPH)).flatMap(faultsOf)
}

/**
 * A field drawn shorter than a line of its own text: its box less its border and padding is less
 * tall than its line, so what is typed (and its placeholder) is cut at the top or the foot.
 */
export function shortFields(scope: string): string[] {
  const frame = document.querySelector(scope)
  if (frame === null) return ['no frame']
  const px = (value: string) => Number.parseFloat(value) || 0
  const fields = frame.querySelectorAll<HTMLElement>(
    'input:not([type="checkbox"], [type="radio"], [type="range"], [type="hidden"]), textarea, select',
  )
  const out: string[] = []
  for (const field of Array.from(fields)) {
    const style = getComputedStyle(field)
    if (field.offsetParent === null || style.opacity === '0' || field.clientWidth <= 1) continue
    const line = style.lineHeight === 'normal' ? 1.2 * px(style.fontSize) : px(style.lineHeight)
    const inner = field.clientHeight - px(style.paddingTop) - px(style.paddingBottom)
    if (inner + 0.5 < line)
      out.push(`${field.tagName.toLowerCase()}.${field.className} ${inner}px for a ${line}px line`)
  }
  return out
}

/** A list drawn as rows (none of its items shows a marker) that keeps the browser's own 40px
 *  indent: its reset was lost, and its rows stand off the edge the rest of the page keeps. */
export function browserIndent(scope: string): string[] {
  const frame = document.querySelector(scope)
  if (frame === null) return ['no frame']
  const marked = (item: Element) => {
    const style = getComputedStyle(item)
    return style.display === 'list-item' && style.listStyleType !== 'none'
  }
  const out: string[] = []
  for (const list of Array.from(frame.querySelectorAll<HTMLElement>('ul, ol'))) {
    if (list.offsetParent === null || list.children.length === 0) continue
    if (Array.from(list.children).some(marked)) continue
    const indent = getComputedStyle(list).paddingInlineStart
    if (indent === '40px')
      out.push(`${list.tagName.toLowerCase()}.${list.className} keeps a ${indent} indent`)
  }
  return out
}
