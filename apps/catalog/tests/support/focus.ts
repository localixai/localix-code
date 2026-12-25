/**
 * Where the keyboard's focus is, judged five ways, each a function the browser runs alone over
 * `document.activeElement` and returning what is wrong, or null: it must be on something a person
 * can see, show that it has the focus, with its ring whole and round, and be named for assistive tools.
 */
// The browser runs each exported function alone, so the helpers it uses must live inside it.
// oxlint-disable unicorn/consistent-function-scoping

/** Out of sight: no box left once every clipping or scrolling ancestor has cut it. */
function focusUnseen(): string | null {
  const node = document.activeElement
  if (!(node instanceof HTMLElement) || node === document.body) return null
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
  if (right - left >= 1 && bottom - top >= 1) return null
  const said = node.getAttribute('aria-label') ?? node.textContent ?? ''
  return `${node.tagName.toLowerCase()}.${node.className} "${said.trim().slice(0, 30)}": focused out of sight`
}

/**
 * Showing the focus is judged by what changes when it leaves: the control's or one of its three
 * nearest ancestors' outline, shadow, border or fill (a text field shows it on the frame around
 * it). Measured with transitions off, since a colour that eases still reads as the focused one;
 * the focus is put back after.
 */
function focusUnshown(): string | null {
  const node = document.activeElement
  if (!(node instanceof HTMLElement) || node === document.body) return null
  const looks = () => {
    // A row whose ground reaches past its words draws the ring on that ground, its `::before`; a
    // side's edge is its line, its `::after`.
    const parts = ['::before', '::after'].map((part) => {
      const drawn = getComputedStyle(node, part)
      const ring = [drawn.outlineStyle, drawn.outlineWidth, drawn.outlineColor]
      return [...ring, drawn.backgroundColor].join(' ')
    })
    let at: HTMLElement | null = node
    for (let depth = 0; depth < 4 && at !== null; depth += 1) {
      const style = getComputedStyle(at)
      parts.push(
        [style.outlineStyle, style.outlineWidth, style.outlineColor, style.boxShadow].join(' '),
        [style.borderColor, style.backgroundColor].join(' '),
      )
      at = at.parentElement
    }
    return parts.join('|')
  }
  const still = document.createElement('style')
  still.textContent = '*, *::before, *::after { transition: none !important }'
  document.head.append(still)
  const focused = looks()
  node.blur()
  const away = looks()
  node.focus({ preventScroll: true })
  still.remove()
  if (focused !== away) return null
  const said = node.getAttribute('aria-label') ?? node.getAttribute('placeholder') ?? ''
  return `${node.tagName.toLowerCase()}.${node.className} "${said.slice(0, 30)}": no ring`
}

/**
 * Its ring cut: an outline drawn outside the control, past the edge of an ancestor that clips or
 * scrolls, so a side of it is missing. What is itself scrolled past that edge is no fault: the
 * list shows as much of the control as it has room for.
 */
function focusCut(): string | null {
  const node = document.activeElement
  if (!(node instanceof HTMLElement) || node === document.body) return null
  const own = getComputedStyle(node)
  const reach = Number.parseFloat(own.outlineWidth) + Number.parseFloat(own.outlineOffset)
  if (own.outlineStyle === 'none' || reach <= 0) return null
  const box = node.getBoundingClientRect()
  /** How much of the ring `up` takes away on the side where it takes most. */
  const cutBy = (up: Element) => {
    const style = getComputedStyle(up)
    const paint = style.contain.includes('paint')
    const across = paint || style.overflowX !== 'visible'
    const down = paint || style.overflowY !== 'visible'
    const at = up.getBoundingClientRect()
    const [left, top] = [at.left + up.clientLeft, at.top + up.clientTop]
    const rooms: readonly (readonly [boolean, number])[] = [
      [across, box.left - left],
      [across, left + up.clientWidth - box.right],
      [down, box.top - top],
      [down, top + up.clientHeight - box.bottom],
    ]
    const held = rooms.filter(([clips, room]) => clips && room >= -1)
    return Math.max(0, ...held.map(([, room]) => reach - room))
  }
  for (let up = node.parentElement; up !== null && up !== document.body; up = up.parentElement) {
    const cut = cutBy(up)
    if (cut > 0.6) {
      const said = node.getAttribute('aria-label') ?? node.textContent ?? ''
      return `${node.tagName.toLowerCase()}.${node.className} "${said.trim().slice(0, 30)}": its ring is cut ${cut.toFixed(1)}px by .${up.className}`
    }
    if (getComputedStyle(up).position === 'fixed') return null
  }
  return null
}

/** Its ring square: an outline follows the control's own corners, so one with none is drawn as a
 *  bare box beside every other, rounded one. A box the system draws (a list's checkbox) has corners
 *  of its own and says none. */
function focusSquare(): string | null {
  const node = document.activeElement
  if (!(node instanceof HTMLElement) || node === document.body) return null
  const own = getComputedStyle(node)
  if (own.outlineStyle === 'none' || own.borderRadius !== '0px') return null
  if (node.matches('input') && own.appearance === 'auto') return null
  const said = node.getAttribute('aria-label') ?? node.textContent ?? ''
  return `${node.tagName.toLowerCase()}.${node.className} "${said.trim().slice(0, 30)}": its ring is square`
}

/** No name: no label, labelling element, `<label>`, title, placeholder or text. */
function focusUnnamed(): string | null {
  const node = document.activeElement
  if (!(node instanceof HTMLElement) || node === document.body) return null
  const labelled = node.getAttribute('aria-labelledby')
  const label = Array.from((node as HTMLInputElement).labels ?? [])
    .map((each) => each.textContent ?? '')
    .join(' ')
    .trim()
  const name =
    node.getAttribute('aria-label') ??
    (labelled === null ? null : document.getElementById(labelled)?.textContent) ??
    (label === '' ? null : label) ??
    node.getAttribute('title') ??
    node.getAttribute('placeholder') ??
    node.textContent
  if ((name ?? '').trim() !== '') return null
  return `${node.tagName.toLowerCase()}.${node.className}: no name`
}

/** The five, in the order a fault is looked for. */
export const FOCUS_CHECKS = [
  focusUnseen,
  focusUnshown,
  focusCut,
  focusSquare,
  focusUnnamed,
] as const
