/**
 * A terminal's picture for the agent: its screen as the page draws it, cells, colours and cursor,
 * painted on a canvas in the page's own font and theme at twice its size at least (so its text
 * reads) and encoded as JPEG, its long side at most 1280 px, at quality 0.7. A terminal view in
 * sight says it is drawn (`useShotSource`); one drawn nowhere has no picture, and the agent reads
 * its text alone. `shotOps` is the pure plan of what is painted.
 */
import type { TerminalLook, TerminalScreen, TerminalSpan } from '@localix-code/contracts'
import type { RefObject } from 'react'
import { useEffect, useRef } from 'react'

import { charsOf } from '../controls/terminal-keys.ts'

/** The page's look a screen is painted in: its default colours and one cell's size, in px. */
export interface ShotLook {
  readonly fg: string
  readonly bg: string
  readonly cell: number
  readonly line: number
}

/** One step of the painting: a box filled, or a run of text from a cell. */
export type ShotOp =
  | {
      readonly op: 'fill'
      readonly x: number
      readonly y: number
      readonly w: number
      readonly h: number
      readonly color: string
    }
  | {
      readonly op: 'text'
      readonly x: number
      readonly y: number
      readonly text: string
      readonly color: string
      readonly bold: boolean
      readonly italic: boolean
      readonly faint: boolean
    }

/** A span's colours, swapped when inverse: a side with none of its own takes the page's. */
function colorsOf(look: TerminalLook | null, page: ShotLook) {
  const fg = look?.fg ?? page.fg
  const bg = look?.bg ?? null
  return look?.inverse ? { fg: bg ?? page.bg, bg: fg } : { fg, bg }
}

/** The cursor's box at its cell, by its shape: a block, a bar, an underline or a hollow box. */
function cursorOps(screen: TerminalScreen, page: ShotLook): readonly ShotOp[] {
  const at = screen.cursor
  if (at === null) return []
  const x = at.x * page.cell
  const y = at.y * page.line
  const box = (bx: number, by: number, w: number, h: number): ShotOp => ({
    op: 'fill',
    x: bx,
    y: by,
    w,
    h,
    color: page.fg,
  })
  const thin = Math.max(1, Math.round(page.line / 12))
  if (at.shape === 'bar') return [box(x, y, thin * 2, page.line)]
  if (at.shape === 'underline') return [box(x, y + page.line - thin * 2, page.cell, thin * 2)]
  if (at.shape === 'hollow') {
    return [
      box(x, y, page.cell, thin),
      box(x, y + page.line - thin, page.cell, thin),
      box(x, y, thin, page.line),
      box(x + page.cell - thin, y, thin, page.line),
    ]
  }
  return [box(x, y, page.cell, page.line)]
}

/** A span's ground (none where it has no colour of its own) and its text, at row `y`. */
function spanOps(span: TerminalSpan, y: number, page: ShotLook) {
  const { fg, bg } = colorsOf(span.look, page)
  const width = span.wide ? 2 : charsOf(span.text).length
  const x = span.x * page.cell
  const top = y * page.line
  const fill: ShotOp | null =
    bg === null ? null : { op: 'fill', x, y: top, w: width * page.cell, h: page.line, color: bg }
  const text: ShotOp = {
    op: 'text',
    x,
    y: top,
    text: span.text,
    color: fg,
    bold: span.look?.bold === true,
    italic: span.look?.italic === true,
    faint: span.look?.faint === true,
  }
  return { fill, text, width }
}

/** What painting `screen` in `page` does, in order: the ground, each span's ground and text, the
 * cursor, and the character under a block cursor in the ground's colour. */
export function shotOps(screen: TerminalScreen, page: ShotLook): readonly ShotOp[] {
  const ops: ShotOp[] = [
    {
      op: 'fill',
      x: 0,
      y: 0,
      w: screen.cols * page.cell,
      h: screen.rows * page.line,
      color: page.bg,
    },
  ]
  let under: ShotOp | null = null
  screen.lines.forEach((row, y) => {
    for (const span of row) {
      if (span.look?.invisible) continue
      const { fill, text, width } = spanOps(span, y, page)
      if (fill !== null) ops.push(fill)
      ops.push(text)
      const cursor = screen.cursor
      const covers = cursor !== null && cursor.x >= span.x && cursor.x < span.x + width
      if (covers && cursor.y === y && cursor.shape === 'block') {
        const char = span.wide ? span.text : (charsOf(span.text)[cursor.x - span.x] ?? '')
        under = { ...text, x: cursor.x * page.cell, text: char, color: page.bg }
      }
    }
  })
  return [...ops, ...cursorOps(screen, page), ...(under === null ? [] : [under])]
}

/** The long side of a picture, in pixels, and its JPEG quality: text readable, size small. */
const MAX_EDGE = 1280
const QUALITY = 0.7

/** What a drawn terminal gives: its screen now, and the element it is drawn in. */
interface Source {
  readonly screen: () => TerminalScreen
  readonly at: HTMLElement
}

/** The terminals drawn now, by id: the last view to draw one is the one pictured. */
const drawn = new Map<string, Source>()

/** Says terminal `id` is drawn in `at` with `screen` while the view lives. */
export function useShotSource(
  id: string | null,
  screen: TerminalScreen,
  at: RefObject<HTMLElement | null>,
): void {
  const latest = useRef(screen)
  latest.current = screen
  useEffect(() => {
    const element = at.current
    if (id === null || element === null) return undefined
    const source: Source = { screen: () => latest.current, at: element }
    drawn.set(id, source)
    return () => {
      if (drawn.get(id) === source) drawn.delete(id)
    }
  }, [id, at])
}

/** A colour the page's CSS gives `value` (a token, `light-dark()`), read off a probe in `at`. */
function resolved(at: HTMLElement, value: string): string {
  const probe = document.createElement('span')
  probe.style.color = value
  at.append(probe)
  const color = getComputedStyle(probe).color
  probe.remove()
  return color
}

const base64 = async (blob: Blob): Promise<string> => {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let text = ''
  for (let at = 0; at < bytes.length; at += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  }
  return btoa(text)
}

type Fill = Extract<ShotOp, { op: 'fill' }>
type Text = Extract<ShotOp, { op: 'text' }>

/** How each step is painted, given the font and the row's height (LS-TYPE-3). */
const PAINT: {
  readonly [K in ShotOp['op']]: (
    g: CanvasRenderingContext2D,
    op: Extract<ShotOp, { op: K }>,
    font: { readonly face: string; readonly line: number },
  ) => void
} = {
  fill: (g, op: Fill) => {
    g.fillStyle = op.color
    g.fillRect(op.x, op.y, op.w, op.h)
  },
  text: (g, op: Text, font) => {
    g.font = `${op.italic ? 'italic ' : ''}${op.bold ? '600 ' : ''}${font.face}`
    g.globalAlpha = op.faint ? 0.6 : 1
    g.fillStyle = op.color
    g.fillText(op.text, op.x, op.y + font.line / 2)
    g.globalAlpha = 1
  },
}

/** `screen` painted in the look of the element it is drawn in, as JPEG; null where the page
 * cannot paint. */
async function pictured(screen: TerminalScreen, at: HTMLElement) {
  const style = getComputedStyle(at)
  const face = `${style.fontSize} ${style.fontFamily}`
  const row = at.querySelector('.lx-signin-row')?.getBoundingClientRect().height ?? 0
  const line = row > 0 ? row : Number.parseFloat(style.fontSize) * 1.3
  const canvas = document.createElement('canvas')
  const g = canvas.getContext('2d')
  if (g === null) return null
  g.font = face
  const cell = g.measureText('M'.repeat(10)).width / 10
  const page: ShotLook = { fg: style.color, bg: resolved(at, 'var(--lx-bg)'), cell, line }
  const w = screen.cols * cell
  const h = screen.rows * line
  const scale = Math.min(Math.max(window.devicePixelRatio || 1, 2), MAX_EDGE / Math.max(w, h, 1))
  canvas.width = Math.max(1, Math.round(w * scale))
  canvas.height = Math.max(1, Math.round(h * scale))
  g.scale(scale, scale)
  g.textBaseline = 'middle'
  for (const op of shotOps(screen, page)) {
    ;(PAINT[op.op] as (g: CanvasRenderingContext2D, op: ShotOp, font: object) => void)(g, op, {
      face,
      line,
    })
  }
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', QUALITY))
  return blob === null ? null : { data: await base64(blob), mimeType: 'image/jpeg' }
}

/** A picture of terminal `id` as it is drawn now (JPEG, base64); null while it is drawn nowhere. */
export async function terminalShot(
  id: string,
): Promise<{ readonly data: string; readonly mimeType: string } | null> {
  const source = drawn.get(id)
  if (source === undefined) return null
  const screen = source.at.querySelector<HTMLElement>('.lx-signin-screen') ?? source.at
  return pictured(source.screen(), screen)
}
