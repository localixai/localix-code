/**
 * What a person's comment says about the element it is on: its tag, its words, a stable
 * selector, the way down to it, its box and look, and where in the source it was written.
 */
import { type Loose } from './seen'
import { read, textOf } from './start'

const FB_MAX_TEXT = 300
const FB_STYLES = [
  'display',
  'position',
  'color',
  'background-color',
  'font-size',
  'font-weight',
  'padding',
  'margin',
  'border-radius',
]

export const fbClip = (s: unknown, n = FB_MAX_TEXT): string => {
  const t = textOf(s || '')
    .replace(/\s+/g, ' ')
    .trim()
  return t.length > n ? `${t.slice(0, n)}…` : t
}

/** A box as a rectangle has it: where it starts and how big it is. */
export interface Rect {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

export const fbBox = (r: Rect) => ({
  x: Math.round(r.left),
  y: Math.round(r.top),
  width: Math.round(r.width),
  height: Math.round(r.height),
})

// A stable selector: the nearest id, then each step's tag and place among its own kind.
export function fbSelector(e: Element): string {
  const steps: string[] = []
  for (
    let n: Element | null = e;
    n && n.nodeType === 1 && n !== document.documentElement;
    n = n.parentElement
  ) {
    if (n.id && !/\d{4,}/.test(n.id)) {
      steps.unshift(`#${CSS.escape(n.id)}`)
      break
    }
    const at = n
    const same = at.parentElement
      ? [...at.parentElement.children].filter((c) => c.tagName === at.tagName)
      : []
    const tag = at.tagName.toLowerCase()
    steps.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(at) + 1})` : tag)
  }
  return steps.join(' > ')
}

// How a person would name the way down: tags with their first class, at most six deep.
function fbPath(e: Element): string {
  const steps: string[] = []
  for (let n: Element | null = e; n && n.nodeType === 1 && steps.length < 6; n = n.parentElement) {
    const cls = typeof n.className === 'string' ? n.className.trim().split(/\s+/)[0] : ''
    steps.unshift(n.tagName.toLowerCase() + (n.id ? `#${n.id}` : cls ? `.${cls}` : ''))
  }
  return steps.join(' > ')
}

/** Where a framework's development build says an element was written. */
interface Written {
  readonly fileName?: string
  readonly lineNumber?: number
  readonly columnNumber?: number
}
/** A component of a framework's development tree, as it keeps it on the element it rendered. */
interface Fiber {
  readonly return?: Fiber | null
  readonly type?:
    | (((...args: never[]) => unknown) & { readonly displayName?: string })
    | string
    | null
  readonly _debugSource?: Written | null
  readonly memoizedProps?: { readonly __source?: Written } | null
}

// The framework's own names for where a component was written: on its fiber, and on its props.
const DEBUG_SOURCE = '_debugSource'
const PROPS_SOURCE = '__source'

// Where in the source a page stamped the element, or the nearest one around it, was written.
function stamped(e: Element) {
  for (let n: Element | null = e; n && n.nodeType === 1; n = n.parentElement) {
    const loc =
      n.getAttribute('data-source-loc') ||
      n.getAttribute('data-inspector-relative-path') ||
      n.getAttribute('data-source-file')
    if (loc)
      return {
        file: loc,
        line:
          n.getAttribute('data-inspector-line') || n.getAttribute('data-source-line') || undefined,
      }
  }
  return undefined
}

// Where React's development fiber says the element was written, and the components around it.
function fiberSource(e: Element) {
  const key = Object.keys(e).find(
    (k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'),
  )
  const components: string[] = []
  // The framework's own record, which it keeps under that key in the shape above.
  const fiber = (key ? read(e, key) : null) as Fiber | null | undefined
  for (let f = fiber, i = 0; f && i < 40; f = f.return, i++) {
    // A component's record holds its function; a host element's, the tag's name.
    const made = f.type
    const name = typeof made === 'function' ? made.displayName || made.name : null
    if (name && components.length < 4) components.push(name)
    const s = f[DEBUG_SOURCE] || f.memoizedProps?.[PROPS_SOURCE]
    if (s?.fileName)
      return { file: s.fileName, line: s.lineNumber, column: s.columnNumber, components }
  }
  return components.length ? { components } : undefined
}

// Where in the source the element was written, when the page says: a stamped attribute, else
// React's development fiber. Best effort; nothing when neither is there.
const fbSource = (e: Element) => stamped(e) ?? fiberSource(e)

function fbStyles(e: Element): Record<string, string> {
  const style = getComputedStyle(e)
  const kept: Record<string, string> = {}
  for (const name of FB_STYLES) kept[name] = style.getPropertyValue(name)
  return kept
}

// The element's opening tag alone, written from its attributes: `outerHTML` would write the whole subtree.
const fbTag = (e: Element): string =>
  `<${e.localName}${[...e.attributes]
    .map((a) => ` ${a.name}="${a.value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`)
    .join('')}>`.slice(0, 200)

export function fbElement(e: Loose) {
  return {
    tag: fbTag(e),
    role: e.getAttribute('role') || undefined,
    name:
      fbClip(
        e.getAttribute('aria-label') || e.getAttribute('title') || e.getAttribute('alt') || '',
        120,
      ) || undefined,
    text: fbClip(e.innerText || e.textContent),
    selector: fbSelector(e),
    path: fbPath(e),
    box: fbBox(e.getBoundingClientRect()),
    styles: fbStyles(e),
    source: fbSource(e),
  }
}
