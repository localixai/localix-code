/**
 * The layout rules of docs/client-architecture.md that a count can hold, as one ratchet
 * (`config/styles-baseline.json`): what exists is written down per rule and file and may only go
 * away; a new file starts at zero (TERM-119).
 *
 *   raw-px          a size or a space in px outside the token sheets: space, size, position, type
 *                   and radii come from `--lx-*`. A space is a token even at 1px; a 1px line (a
 *                   rule's width or height, a border, an outline) and zero are not counted
 *   own-scale       a custom property of the ui's own sheet that holds a size in px
 *                   (`--git-8: 8px`): a second scale beside the tokens, which no theme, text size
 *                   or phone reaches. A part's name for a token (`--row: var(--lx-row-sm)`) and a
 *                   1px line are not counted
 *   width-media     a media query on the viewport's width or height: a component adapts to the
 *                   room it is given (`@container`); media queries are for input and preferences
 *   z-index         a literal `z-index`: layers come from the `--lx-z-*` scale
 *   tw-space        a Tailwind spacing class (`p-4`, `gap-2`…) in a component: the shared stack's
 *                   space is `--lx-space-*`
 *   tw-colour       a Tailwind colour class of the frozen Remote names (`bg-surface…`,
 *                   `text-text…`): colours are `--lx-*`
 *   touch-hover     a `:hover` selector outside `@media (hover: hover)` (or `pointer: fine`): a
 *                   touch screen keeps a tapped control "hovered", so its pointing look sticks
 *   ui-restyle      a selector of a shared ui class (`.lx-…`, `.fd-…`) in a sheet outside the ui's
 *                   own (`packages/ui`, `packages/ui-kit`, `packages/editor`): a host or the
 *                   catalogue would draw the primitive its own way, and what the catalogue shows
 *                   would not be what every product draws. A host sets tokens (`--lx-*`), never a
 *                   primitive's look
 *   ui-markup       a ui class written by hand in an app's component (`className="lx-button"`):
 *                   the app draws a copy of a primitive instead of taking it from the ui. A page's
 *                   root (`lx-ground`, `lx-viewport`) and the two classes that are primitives with
 *                   no component of their own (`lx-input`, a field; `lx-quiet`, a quiet line) are
 *                   allowed
 *
 * The stylesheets and components of the TypeScript workspace are read (`files.ts`); the token
 * sheets, which name the sizes, are not. A comment is not code.
 */
import { WORKSPACE, repoFiles, textOf } from './files.ts'
import { ratchet, tally } from './ratchet.ts'

/** The sheets that define the tokens: sizes are named there, once. */
const TOKEN_SHEETS = new Set([
  'packages/ui-kit/src/styles/tokens.css',
  'packages/ui/src/styles/tailwind/tokens.css',
  'packages/ui/src/styles/tailwind/theme.css',
])

/** The properties whose px values are sizes or spaces. */
const SIZED =
  /(?:^|[;{\s])((?:padding|margin|gap|row-gap|column-gap|inset|top|right|bottom|left|width|height|min-width|min-height|max-width|max-height|font-size|line-height|border-radius|flex-basis)(?:-[a-z-]+)?)\s*:([^;}]*)/g
const PX = /(?<![\w.-])(\d*\.?\d+)px\b/g
const WIDTH_MEDIA = /@media[^{]*\b(?:min-|max-)?(?:width|height)\b/g
const Z_LITERAL = /z-index\s*:\s*-?\d/g
const TW_SPACE =
  /(?<=["'`\s])-?(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y|space-x|space-y)-(?:\d+(?:\.\d+)?|px)(?=["'`\s])/g
const TW_COLOUR =
  /(?<=["'`\s:])(?:bg|text|border|ring|fill|stroke)-(?:surface|text|border|background|foreground|muted|card|primary|accent)[\w-]*(?=["'`\s])/g

const withoutComments = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ')

/** The properties a 1px line is drawn with: a rule's own width or height. */
const LINE = /^(?:width|height|min-width|min-height|max-width|max-height)$/

/** The hover selectors of a sheet outside a block that holds a pointer able to hover. */
function touchHover(css: string): number {
  let count = 0
  const open: boolean[] = []
  let selector = ''
  for (const ch of css) {
    if (ch === '{') {
      const head = selector.trim()
      const hovers = head.startsWith('@') && /\((?:hover:\s*hover|pointer:\s*fine)\)/.test(head)
      if (!head.startsWith('@') && head.includes(':hover') && !open.includes(true)) count += 1
      open.push(hovers)
      selector = ''
    } else if (ch === '}') {
      open.pop()
      selector = ''
    } else if (ch === ';') selector = ''
    else selector += ch
  }
  return count
}

/** The px sizes and spaces of a sheet: zero and a 1px line aside, a space counted at any size. */
function rawPx(css: string): number {
  let count = 0
  for (const [, property, value] of css.matchAll(SIZED)) {
    for (const [, number] of (value ?? '').matchAll(PX)) {
      const px = Number(number)
      if (px === 0 || (px <= 1 && LINE.test(property ?? ''))) continue
      count += 1
    }
  }
  return count
}

/** A custom property and its value, as a sheet declares it. */
const OWN_PROPERTY = /(?:^|[;{\s])--[\w-]+\s*:([^;}]*)/g

/** The custom properties of a sheet that hold a size in px: zero and a 1px line aside. */
const ownScale = (css: string): number =>
  [...css.matchAll(OWN_PROPERTY)].filter(([, value]) =>
    [...(value ?? '').matchAll(PX)].some(([, number]) => Number(number) > 1),
  ).length

/** The sheets of the ui itself: the one owner of every `.lx-` and `.fd-` class's look. */
const UI_SHEETS = /^packages\/(?:ui|ui-kit|editor)\//
/** The editor's development page imitates a side bar narrower than its window: not a product. */
const DEV_FRAME = 'apps/vscode/page/src/dev/'
/** A selector naming a ui class, in a sheet with its comments taken out. */
const UI_SELECTOR = /(?:^|[}\s,>+~(])[^{}@;]*\.(?:lx|fd)-[\w-]+[^{};]*\{/g
/** The ui classes an app may write: a page's root, and primitives that are a class alone. */
const OPEN_CLASSES = new Set(['lx-ground', 'lx-viewport', 'lx-input', 'lx-quiet'])
/** A class name written in an app: a `className` string or a root's `className =` assignment. */
const CLASS_TEXT = /className\s*[=:]\s*(?:\{?\s*)?["'`]([^"'`]*)["'`]/g

/** The ui classes an app's component writes by hand, beyond the ones it may. */
function uiMarkup(code: string): number {
  let count = 0
  for (const [, names] of code.matchAll(CLASS_TEXT)) {
    for (const name of (names ?? '').split(/\s+/)) {
      if (/^(?:lx|fd)-/.test(name) && !OPEN_CLASSES.has(name)) count += 1
    }
  }
  return count
}

const found: { rule: string; file: string }[] = []
const add = (rule: string, file: string, times: number) => {
  for (let i = 0; i < times; i += 1) found.push({ rule, file })
}
for (const file of repoFiles()) {
  if (!WORKSPACE.test(file) || /\/(?:tests|generated|dist)\//.test(file)) continue
  if (!/\.(?:css|tsx?)$/.test(file) || TOKEN_SHEETS.has(file)) continue
  const text = await textOf(file)
  if (text === null) continue
  if (file.endsWith('.css')) {
    const css = withoutComments(text)
    add('raw-px', file, rawPx(css))
    if (UI_SHEETS.test(file)) add('own-scale', file, ownScale(css))
    add('width-media', file, css.match(WIDTH_MEDIA)?.length ?? 0)
    add('z-index', file, css.match(Z_LITERAL)?.length ?? 0)
    add('touch-hover', file, touchHover(css))
    if (!UI_SHEETS.test(file) && !file.startsWith(DEV_FRAME))
      add('ui-restyle', file, css.match(UI_SELECTOR)?.length ?? 0)
  } else {
    const code = withoutComments(text)
    if (file.endsWith('.tsx')) {
      add('tw-space', file, code.match(TW_SPACE)?.length ?? 0)
      add('tw-colour', file, code.match(TW_COLOUR)?.length ?? 0)
    }
    if (file.startsWith('apps/')) add('ui-markup', file, uiMarkup(code))
  }
}

await ratchet('check-styles', 'config/styles-baseline.json', tally(found))
