/**
 * Terminal output read into styled runs: SGR sequences (colours, bold, dim, italic, underline,
 * inverse) become a style per run, every other escape (cursor moves, titles, hyperlinks' framing)
 * is dropped, and a carriage return lets a line overwrite itself the way a progress bar does.
 *
 * Colours stay on the theme (S23): the sixteen named ones are the theme's terminal colours, and a
 * 256-colour or true-colour request is drawn in the nearest of those sixteen.
 */

export interface AnsiStyle {
  /** 0 to 15, an index into the theme's terminal colours; null for the default. */
  readonly fg: number | null
  readonly bg: number | null
  readonly bold: boolean
  readonly dim: boolean
  readonly italic: boolean
  readonly underline: boolean
  readonly inverse: boolean
}

export interface AnsiRun {
  readonly text: string
  readonly style: AnsiStyle
}

export const PLAIN: AnsiStyle = {
  fg: null,
  bg: null,
  bold: false,
  dim: false,
  italic: false,
  underline: false,
  inverse: false,
}

/** The standard sixteen as RGB, only to find the nearest one for a 256 or true colour. */
const BASE: readonly (readonly [number, number, number])[] = [
  [0, 0, 0],
  [205, 49, 49],
  [13, 188, 121],
  [229, 229, 16],
  [36, 114, 200],
  [188, 63, 188],
  [17, 168, 205],
  [229, 229, 229],
  [102, 102, 102],
  [241, 76, 76],
  [35, 209, 139],
  [245, 245, 67],
  [59, 142, 234],
  [214, 112, 214],
  [41, 184, 219],
  [255, 255, 255],
]

/** The nearest of the sixteen to an RGB colour. */
export function nearestBase(r: number, g: number, b: number): number {
  let best = 0
  let bestDistance = Number.POSITIVE_INFINITY
  BASE.forEach(([br, bg, bb], index) => {
    const distance = (r - br) ** 2 + (g - bg) ** 2 + (b - bb) ** 2
    if (distance < bestDistance) {
      best = index
      bestDistance = distance
    }
  })
  return best
}

const CUBE = [0, 95, 135, 175, 215, 255]

/** A 256-colour index as one of the sixteen. */
export function from256(index: number): number {
  if (index < 16) return index
  if (index >= 232) {
    const level = 8 + (index - 232) * 10
    return nearestBase(level, level, level)
  }
  const cube = index - 16
  const r = CUBE[Math.floor(cube / 36)] ?? 0
  const g = CUBE[Math.floor(cube / 6) % 6] ?? 0
  const b = CUBE[cube % 6] ?? 0
  return nearestBase(r, g, b)
}

type Change = (style: AnsiStyle) => AnsiStyle

/** What each plain SGR code does to the style. */
const CODES: Readonly<Record<number, Change>> = {
  0: () => PLAIN,
  1: (s) => ({ ...s, bold: true }),
  2: (s) => ({ ...s, dim: true }),
  3: (s) => ({ ...s, italic: true }),
  4: (s) => ({ ...s, underline: true }),
  7: (s) => ({ ...s, inverse: true }),
  22: (s) => ({ ...s, bold: false, dim: false }),
  23: (s) => ({ ...s, italic: false }),
  24: (s) => ({ ...s, underline: false }),
  27: (s) => ({ ...s, inverse: false }),
  39: (s) => ({ ...s, fg: null }),
  49: (s) => ({ ...s, bg: null }),
}

/** A colour given by 38/48: `5;n` (256) or `2;r;g;b` (true); returns it and the codes it used. */
function extended(codes: readonly number[], at: number): { color: number | null; used: number } {
  if (codes[at + 1] === 5) return { color: from256(codes[at + 2] ?? 0), used: 2 }
  if (codes[at + 1] === 2) {
    const [r = 0, g = 0, b = 0] = codes.slice(at + 2, at + 5)
    return { color: nearestBase(r, g, b), used: 4 }
  }
  return { color: null, used: 0 }
}

/** The named colour ranges: foreground, bright foreground, background, bright background. */
const RANGES: readonly {
  readonly from: number
  readonly side: 'fg' | 'bg'
  readonly base: number
}[] = [
  { from: 30, side: 'fg', base: 0 },
  { from: 90, side: 'fg', base: 8 },
  { from: 40, side: 'bg', base: 0 },
  { from: 100, side: 'bg', base: 8 },
]

/** A plain code's effect: a named colour, or an attribute from `CODES`. */
function plainCode(style: AnsiStyle, code: number): AnsiStyle {
  const range = RANGES.find((entry) => code >= entry.from && code <= entry.from + 7)
  if (range) return { ...style, [range.side]: range.base + code - range.from }
  return CODES[code]?.(style) ?? style
}

/** The style after one SGR sequence's codes (`1;31`, `38;5;208`, empty for reset). */
export function applySgr(style: AnsiStyle, params: string): AnsiStyle {
  const codes = params === '' ? [0] : params.split(';').map((code) => Number(code) || 0)
  let next = style
  for (let at = 0; at < codes.length; at++) {
    const code = codes[at] ?? 0
    if (code === 38 || code === 48) {
      const { color, used } = extended(codes, at)
      next = code === 38 ? { ...next, fg: color } : { ...next, bg: color }
      at += used
    } else next = plainCode(next, code)
  }
  return next
}

/** Each line keeps only what was written after its last carriage return. */
export function settleReturns(text: string): string {
  return text
    .replaceAll('\r\n', '\n')
    .split('\n')
    .map((line) => line.slice(line.lastIndexOf('\r') + 1))
    .join('\n')
}

// CSI (ESC [ … final), OSC (ESC ] … BEL or ESC \), and two-byte escapes.
// oxlint-disable-next-line no-control-regex
const ESCAPE = /\u001b(?:\[([0-9;?]*)([@-~])|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[@-Z\\-_])/g

/** The output as runs of one style each; neighbours of the same style are merged. */
export function parseAnsi(output: string): AnsiRun[] {
  const text = settleReturns(output)
  const runs: AnsiRun[] = []
  let style = PLAIN
  let last = 0
  const push = (piece: string) => {
    if (piece.length === 0) return
    const previous = runs.at(-1)
    if (previous && previous.style === style)
      runs[runs.length - 1] = { text: previous.text + piece, style }
    else runs.push({ text: piece, style })
  }
  for (const match of text.matchAll(ESCAPE)) {
    push(text.slice(last, match.index))
    last = match.index + match[0].length
    if (match[2] === 'm') style = applySgr(style, match[1] ?? '')
  }
  push(text.slice(last))
  return runs
}

/** The last `max` lines of the output and how many were left out before them. */
export function tailLines(output: string, max: number): { text: string; hidden: number } {
  const lines = output.split('\n')
  if (lines.length <= max) return { text: output, hidden: 0 }
  return { text: lines.slice(-max).join('\n'), hidden: lines.length - max }
}
