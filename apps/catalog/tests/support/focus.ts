/**
 * Where the keyboard's focus is, judged three ways, each a function the browser runs alone over
 * `document.activeElement` and returning what is wrong, or null: it must be on something a person
 * can see, show that it has the focus, and be named for assistive tools.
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
    const parts: string[] = []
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

/** The three, in the order a fault is looked for. */
export const FOCUS_CHECKS = [focusUnseen, focusUnshown, focusUnnamed] as const
