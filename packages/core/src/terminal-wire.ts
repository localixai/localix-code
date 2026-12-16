/**
 * A terminal's frames and keys between the daemon's shapes (the SDK's, decoded against its schema)
 * and the view's (`@localix-code/contracts`' terminal): a span's look resolved from its frame's
 * list of looks, a cursor shape this client does not know drawn as a block, and a key's
 * modifiers sent only when held.
 */
import type {
  TerminalColors as WireColors,
  TerminalCursor as WireCursor,
  TerminalInput,
  TerminalsFrameNotification,
  TerminalStyle,
} from '@localix-ai/localixd-sdk'
import type {
  CursorShape,
  TerminalColors,
  TerminalCursor,
  TerminalFound,
  TerminalFrame,
  TerminalKey,
  TerminalLook,
  TerminalMark,
} from '@localix-code/contracts'
import { CURSOR_SHAPES } from '@localix-code/contracts'

const SHAPES: readonly string[] = CURSOR_SHAPES

function lookOf(style: TerminalStyle | undefined): TerminalLook | null {
  if (style === undefined) return null
  const { fg, bg, underlineColor, bold, italic, faint, blink, inverse, invisible, strike } = style
  const look: TerminalLook = {
    ...(fg === undefined ? {} : { fg }),
    ...(bg === undefined ? {} : { bg }),
    ...(underlineColor === undefined ? {} : { underlineColor }),
    ...(bold ? { bold } : {}),
    ...(italic ? { italic } : {}),
    ...(faint ? { faint } : {}),
    ...(blink ? { blink } : {}),
    ...(inverse ? { inverse } : {}),
    ...(invisible ? { invisible } : {}),
    ...(strike ? { strike } : {}),
    ...(style.overline ? { overline: style.overline } : {}),
    ...(style.underline === undefined ? {} : { underline: style.underline }),
  }
  return Object.keys(look).length === 0 ? null : look
}

function cursorOf(cursor: WireCursor | undefined): TerminalCursor | null {
  if (cursor === undefined) return null
  const shape = (SHAPES.includes(cursor.shape) ? cursor.shape : 'block') as CursorShape
  return { x: cursor.x, y: cursor.y, shape, blinking: cursor.blinking }
}

function colorsOf(colors: WireColors | undefined): TerminalColors | null {
  if (colors === undefined) return null
  return {
    foreground: colors.foreground,
    background: colors.background,
    cursor: colors.cursor ?? null,
  }
}

/** A frame as the view folds it. */
export function frameOf(frame: TerminalsFrameNotification): TerminalFrame {
  const looks = frame.styles.map(lookOf)
  return {
    terminal: frame.terminalId,
    cols: frame.cols,
    rows: frame.rows,
    full: frame.full,
    lines: frame.lines.map((line) => ({
      y: line.y,
      wrapped: line.wrapped === true,
      spans: line.spans.map((span) => ({
        x: span.x,
        text: span.text,
        look: span.style === undefined ? null : (looks[span.style] ?? null),
        wide: span.wide === true,
      })),
    })),
    cursor: cursorOf(frame.cursor),
    alternate: frame.alternate,
    colors: colorsOf(frame.colors),
    scroll: { total: frame.scroll.total, offset: frame.scroll.offset, len: frame.scroll.len },
    mouse: frame.mouseTaken === true,
    found: foundOf(frame),
  }
}

const markOf = (at: { y: number; from: number; to: number }): TerminalMark => ({
  y: at.y,
  from: at.from,
  to: at.to,
})

/** The page's find as a frame tells it: the daemon sends its count on every frame while it has one. */
function foundOf(frame: TerminalsFrameNotification): TerminalFound | null {
  if (frame.found === undefined) return null
  return {
    marks: (frame.matches ?? []).map(markOf),
    current: frame.current === undefined ? null : markOf(frame.current),
    at: frame.found.at,
    total: frame.found.total,
  }
}

type Inputs = {
  readonly [T in TerminalKey['type']]: (key: Extract<TerminalKey, { type: T }>) => TerminalInput
}

const INPUTS: Inputs = {
  text: (key) => ({ type: 'text', text: key.text }),
  paste: (key) => ({ type: 'paste', text: key.text }),
  key: (key) => {
    const held = Object.entries(key.mods).filter(([, on]) => on)
    return {
      type: 'key',
      code: key.code,
      ...(key.text === null ? {} : { text: key.text }),
      ...(held.length === 0 ? {} : { mods: Object.fromEntries(held) }),
      ...(key.optionMeta ? { optionMeta: true } : {}),
    }
  },
  wheel: (key) => ({ type: 'wheel', by: key.by, x: key.x, y: key.y }),
}

/** A key as `terminals/input` takes it. */
export function keyOf(key: TerminalKey): TerminalInput {
  return (INPUTS[key.type] as (key: TerminalKey) => TerminalInput)(key)
}
