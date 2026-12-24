/**
 * Copying from a frame Figma gives no clipboard: the browser's own way is refused there, and the
 * older one, which copies what is selected, is not. The page's `navigator.clipboard` is given a
 * `writeText` that falls back to it, so every Copy of the ui works with no way of its own.
 */

/** Copies `text` as a selection of the page's, the focus given back; whether it was copied. */
function copySelected(text: string): boolean {
  const before = document.activeElement
  const held = document.createElement('textarea')
  held.value = text
  held.setAttribute('aria-hidden', 'true')
  held.style.cssText = 'position:fixed;inset:0 auto auto 0;opacity:0;pointer-events:none'
  document.body.append(held)
  held.select()
  const copied = document.execCommand('copy')
  held.remove()
  if (before instanceof HTMLElement) before.focus({ preventScroll: true })
  return copied
}

export async function copy(text: string): Promise<void> {
  if (copySelected(text)) return
  throw new Error('Figma did not let it be copied')
}

export function giveClipboard(): void {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: copy },
  })
}
