/**
 * A terminal the daemon runs and keeps the screen of (`_ai.localix/terminals/*`), as every page
 * draws it: rows of styled text, the cursor and the colours, folded from the frames the daemon
 * sends by `@localix-code/view`'s `applyFrame`. A span carries its look itself rather than its
 * place in one frame's list of looks, so a row kept from an earlier frame reads the same; and
 * what a person types goes back as key events, which the daemon encodes as the program asked.
 * Today the agents' sign-in programs run so (`SignInTerminal`); the shapes are a terminal's own.
 */
import type { HarnessId } from './brand.ts'

/** A colour as the daemon says it: `#rrggbb`. */
export type TerminalColor = string

export const CURSOR_SHAPES = ['block', 'bar', 'underline', 'hollow'] as const
/** How the cursor is drawn; a shape the daemon names that this client does not know is a block. */
export type CursorShape = (typeof CURSOR_SHAPES)[number]

/** How a span looks; a field absent is the terminal's default for it. */
export interface TerminalLook {
  readonly fg?: TerminalColor
  readonly bg?: TerminalColor
  readonly underlineColor?: TerminalColor
  readonly bold?: true
  readonly italic?: true
  readonly faint?: true
  readonly blink?: true
  readonly inverse?: true
  readonly invisible?: true
  readonly strike?: true
  readonly overline?: true
  /** `single`, `double`, `curly`, `dotted`, `dashed`; absent: not underlined. */
  readonly underline?: string
}

/** A run of text in one look, from column `x`. */
export interface TerminalSpan {
  readonly x: number
  readonly text: string
  /** Null: the terminal's default look. */
  readonly look: TerminalLook | null
  /** One character two columns wide. */
  readonly wide: boolean
}

/** One row of the screen: its spans, left to right; an empty row has none. */
export type TerminalRow = readonly TerminalSpan[]

export interface TerminalCursor {
  readonly x: number
  readonly y: number
  readonly shape: CursorShape
  readonly blinking: boolean
}

export interface TerminalColors {
  readonly foreground: TerminalColor
  readonly background: TerminalColor
  /** Null: the page's own choice. */
  readonly cursor: TerminalColor | null
}

/** A match of a find on the screen: its row from the top of what is shown, its first and last column. */
export interface TerminalMark {
  readonly y: number
  readonly from: number
  readonly to: number
}

/**
 * Where this page's find in a terminal stands, as the daemon counts it again while output comes:
 * the matches among the rows shown, the one it is at if shown, and the count (`at` from 1, 0 for
 * none).
 */
export interface TerminalFound {
  readonly marks: readonly TerminalMark[]
  readonly current: TerminalMark | null
  readonly at: number
  readonly total: number
}

/** What a terminal shows now. */
export interface TerminalScreen {
  readonly cols: number
  readonly rows: number
  /** Every row of the screen, top first: `rows` of them. */
  readonly lines: readonly TerminalRow[]
  /** For each row, whether its line goes on in the next row (it wrapped there). */
  readonly wrapped: readonly boolean[]
  /** Null while the program hides it or it is out of view. */
  readonly cursor: TerminalCursor | null
  /** Null until the daemon says them: the page's own. */
  readonly colors: TerminalColors | null
  /** A full-screen program's own screen is shown. */
  readonly alternate: boolean
  /** This page's find in it; null while it has none. */
  readonly found: TerminalFound | null
}

/**
 * One frame the daemon sent, its looks resolved: every row when `full`, else the rows that
 * changed since the previous frame, drawn over what the screen has.
 */
export interface TerminalFrame {
  readonly terminal: string
  readonly cols: number
  readonly rows: number
  readonly full: boolean
  readonly lines: readonly {
    readonly y: number
    readonly spans: TerminalRow
    /** The line goes on in the next row. */
    readonly wrapped: boolean
  }[]
  readonly cursor: TerminalCursor | null
  readonly alternate: boolean
  /** Null: unchanged since the previous frame. */
  readonly colors: TerminalColors | null
  /** Where the rows shown are in the history: kept in all, the first shown, how many. */
  readonly scroll: { readonly total: number; readonly offset: number; readonly len: number }
  /** The program reads the pointer: a drag goes to it rather than selecting. */
  readonly mouse: boolean
  /** This page's find, whole on every frame while it has one; null: none. */
  readonly found: TerminalFound | null
}

export interface TerminalMods {
  readonly shift: boolean
  readonly ctrl: boolean
  readonly alt: boolean
  readonly meta: boolean
}

/**
 * What a person typed into a terminal: text, a paste, a key by its place on the keyboard (the
 * W3C `KeyboardEvent.code`: `KeyA`, `Enter`, `ArrowUp`) with what it types and the modifiers held,
 * or the wheel turned over a cell: the daemon gives it to a program that takes the mouse, as arrow
 * keys to a full-screen one that asked, else moves this view through the history.
 */
export type TerminalKey =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'paste'; readonly text: string }
  | {
      readonly type: 'key'
      readonly code: string
      /** What it types with the layout and the modifiers; null for a key that types nothing. */
      readonly text: string | null
      readonly mods: TerminalMods
      /**
       * The Option (Alt) held is Meta, as the person set it: the key goes with ESC before its
       * unmodified character. False: Option types the layout's character.
       */
      readonly optionMeta: boolean
    }
  | {
      readonly type: 'wheel'
      /** Whole rows, negative toward the history. */
      readonly by: number
      /** The cell it turned over: its column and its row on the screen, from 0. */
      readonly x: number
      readonly y: number
    }

/** How a terminal's program ended: its exit code, or the signal that ended it. */
export interface TerminalEnd {
  readonly code: number | null
  readonly signal: number | null
}

/**
 * What the agent was asked once its program ended: nothing (the program did not end well), how it
 * stands and no answer yet (`asked`), its answer came (`said`: the agents' own state says which),
 * or it cannot say (`silent`: an agent with no status to ask), so nothing waits on it forever.
 */
export const SIGN_IN_ASKED = ['none', 'asked', 'said', 'silent'] as const
export type SignInAsked = (typeof SIGN_IN_ASKED)[number]

/**
 * Where an agent's sign-in program stands: asked of the daemon, running on its terminal, ended
 * (its terminal kept, so its last screen shows), or refused before it started.
 */
export type SignInRunState =
  | { readonly at: 'opening' }
  | { readonly at: 'running'; readonly terminal: string }
  | {
      readonly at: 'ended'
      readonly terminal: string
      readonly end: TerminalEnd
      readonly agent: SignInAsked
    }
  | { readonly at: 'failed'; readonly why: string }

/**
 * An agent's own sign-in program (a `terminal` way), run by the daemon on a terminal of its own
 * where the agent runs; one at a time.
 */
export interface SignInTerminal {
  readonly id: HarnessId
  /** The way it runs (`SignInMethod.id`). */
  readonly method: string
  readonly state: SignInRunState
  readonly screen: TerminalScreen
}

/** The size a sign-in program's terminal is opened at: what a phone's width shows whole. */
export const SIGN_IN_COLS = 60
export const SIGN_IN_ROWS = 32

/** A screen of `rows` empty rows. */
export function blankScreen(cols: number, rows: number): TerminalScreen {
  return {
    cols,
    rows,
    lines: Array.from({ length: rows }, () => []),
    wrapped: Array.from({ length: rows }, () => false),
    cursor: null,
    colors: null,
    alternate: false,
    found: null,
  }
}

/** The screen's rows as plain text, without the blanks each ends with. */
export function rowText(row: TerminalRow): string {
  let text = ''
  for (const span of row) text = `${text.padEnd(span.x)}${span.text}`
  return text.trimEnd()
}

/**
 * The screen's lines as the program wrote them: a row that wrapped is one line with the rows it
 * goes on in (a long address reads whole), without the blanks a line ends with, and without the
 * empty lines after the last one that says anything.
 */
export function screenLines(screen: TerminalScreen): readonly string[] {
  const lines: string[] = []
  let open: string | null = null
  screen.lines.forEach((row, y) => {
    const goesOn = screen.wrapped[y] === true
    // A wrapped row is full to its last column: its own blanks are part of the line.
    let text = ''
    for (const span of row) text = `${text.padEnd(span.x)}${span.text}`
    const whole: string = (open ?? '') + (goesOn ? text : text.trimEnd())
    if (goesOn) open = whole
    else {
      lines.push(whole)
      open = null
    }
  })
  if (open !== null) lines.push(open)
  let end = lines.length
  while (end > 0 && lines[end - 1] === '') end -= 1
  return lines.slice(0, end)
}

/** What a page asks of an agent's sign-in program on the daemon's terminal. */
export type SignInRunIntent =
  /** What the person typed into the agent's sign-in program, in order. */
  | {
      readonly type: 'agent.signin.keys'
      readonly id: HarnessId
      readonly keys: readonly TerminalKey[]
    }
  /** The size the place that shows the program's terminal has for it, in cells. */
  | {
      readonly type: 'agent.signin.size'
      readonly id: HarnessId
      readonly cols: number
      readonly rows: number
    }
  /**
   * Stop a harness's sign-in that has not ended (a browser page closed, a key not given): its
   * `auth/login` is cancelled at the daemon and its questions answered as cancelled. The person
   * stopping it is no failure, so nothing is said.
   */
  | { readonly type: 'agent.signin.cancel'; readonly id: HarnessId }
