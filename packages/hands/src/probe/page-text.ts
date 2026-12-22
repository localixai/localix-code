/**
 * The page's whole readable text, a window of it at a time, and where an element a picture is
 * cropped to sits.
 */
import { named } from './target'
import { deep, type Loose, shadowOf, UNSEEN, visible } from './seen'

/** Which window of the text to read: where it starts and how long it is. */
export interface ReadArgs {
  readonly offset?: number
  readonly limit?: number
}

// The words the document shows, and after them those its components keep in trees of their own,
// which its text does not hold.
function wholeText(): string {
  if (!document.body) return ''
  const parts = [document.body.innerText || '']
  for (const e of deep(document.body)) {
    const tree = shadowOf(e)
    if (!tree || !visible(e)) continue
    for (const child of tree.children)
      if (visible(child)) parts.push((child as HTMLElement).innerText || '')
  }
  return parts.filter((part) => part.trim() !== '').join('\n')
}

// The whole document's readable text, a window of it at a time.
export function read(args: ReadArgs | null | undefined): {
  text: string
  total: number
  offset: number
} {
  const text = wholeText()
    .replace(UNSEEN, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
  const offset = Math.max(0, args?.offset || 0)
  let end = offset + (args?.limit || 6000)
  // A window never ends inside an emoji: the next one starts where this one ended.
  const high = text.charCodeAt(end - 1)
  if (end < text.length && end - 1 > offset && high >= 0xd800 && high <= 0xdbff) end--
  return { text: text.slice(offset, end), total: text.length, offset }
}

/** The element a screenshot is cropped to: a ref of the snapshot of `epoch`, or a CSS selector. */
export interface LocateArgs {
  readonly selector: string
  readonly epoch?: string
}

function sought({ selector, epoch }: LocateArgs): Loose {
  if (/^e\d+$/.test(selector)) return named({ ref: selector, ...(epoch ? { epoch } : {}) })
  let e: Element | null
  try {
    e = document.querySelector(selector)
  } catch {
    throw new Error(`not a CSS selector: ${selector}`)
  }
  if (!e) throw new Error(`nothing on the page matches ${selector}`)
  return e
}

// Where the element a screenshot is cropped to sits, in viewport pixels: scrolled into view
// first when it is not wholly there, with a little of what surrounds it, clipped to the viewport.
const CROP_MARGIN = 8
export function locate(args: LocateArgs): { x: number; y: number; width: number; height: number } {
  const e = sought(args)
  const was = e.getBoundingClientRect()
  if (was.top < 0 || was.left < 0 || was.bottom > innerHeight || was.right > innerWidth) {
    e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
  }
  const r = e.getBoundingClientRect()
  const left = Math.max(0, r.left - CROP_MARGIN),
    top = Math.max(0, r.top - CROP_MARGIN)
  const right = Math.min(innerWidth, r.right + CROP_MARGIN),
    bottom = Math.min(innerHeight, r.bottom + CROP_MARGIN)
  if (r.width < 1 || r.height < 1 || right - left < 1 || bottom - top < 1) {
    throw new Error(`${args.selector} has no visible size`)
  }
  return { x: left, y: top, width: right - left, height: bottom - top }
}
