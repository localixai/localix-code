/**
 * The person's terminals on the daemon (`_ai.localix/terminals/*`), whichever device opened them:
 * the list a host shows them in, and the one shown in place of the chat. The daemon runs each
 * program and keeps its screen; a page draws the screen (`TerminalScreen`) and sends back what the
 * person types, scrolls and resizes. A terminal opened on the Mac shows here too, and goes on
 * running when every client has gone.
 */
import type { TerminalKey, TerminalEnd, TerminalScreen } from './terminal.ts'

export const TERMINAL_STATES = ['idle', 'working', 'done', 'blocked', 'error'] as const

/** What the program says of its own state (OSC 7501), the record that wants the person most. */
export type TerminalState = (typeof TERMINAL_STATES)[number]

/** One of the daemon's terminals, as a list shows it. */
export interface TerminalEntry {
  readonly id: string
  /** The folder it opened in. */
  readonly cwd: string
  /** The folder its shell says it is in now; null: not said, `cwd` stands. */
  readonly folder: string | null
  /** The title its program set; null: none. */
  readonly title: string | null
  /** The program in front, by the name it was started as (`claude`, `vim`); null: not known. */
  readonly program: string | null
  readonly state: TerminalState | null
  /** How its program ended; null while it runs. */
  readonly end: TerminalEnd | null
  readonly cols: number
  readonly rows: number
}

/** Where the shown terminal stands: being opened, on the daemon, or never reached. */
export type ShownTerminalAt =
  | { readonly at: 'opening' }
  | { readonly at: 'running'; readonly id: string }
  | { readonly at: 'ended'; readonly id: string; readonly end: TerminalEnd }
  | { readonly at: 'failed'; readonly why: string }

/** The terminal shown in place of the chat. */
export interface ShownTerminal {
  readonly state: ShownTerminalAt
  readonly screen: TerminalScreen
  readonly title: string | null
  /** How many rows of history are above the view; 0 at the bottom, where typing goes. */
  readonly back: number
  /** Rows of history kept in all. */
  readonly history: number
  /** The program reads what it does not show (a password): a host offers no suggestions. */
  readonly secret: boolean
  /** The program takes the pointer: a drag goes to it, not to a selection. */
  readonly mouse: boolean
}

export interface TerminalsView {
  /** The daemon's terminals, oldest first; null until asked. */
  readonly list: readonly TerminalEntry[] | null
  readonly shown: ShownTerminal | null
}

export const NO_TERMINALS: TerminalsView = { list: null, shown: null }

/** The id of the shown terminal while it has one. */
export function shownId(shown: ShownTerminal | null): string | null {
  if (shown === null) return null
  return 'id' in shown.state ? shown.state.id : null
}

/** The names of the person's terminal intents, in the page's list of intents (`INTENTS`). */
export const TERMINAL_INTENT_NAMES = [
  'term.list',
  'term.new',
  'term.show',
  'term.hide',
  'term.keys',
  'term.size',
  'term.scroll',
  'term.close',
  'term.find',
] as const

/**
 * A step of a find in the shown terminal: what to look for (case folded unless `case`), then
 * `next`, the match above toward older output (a find starts at the newest, so it goes back as a
 * terminal's does), `previous`, the match below, or `close`, the end of it.
 */
export type TerminalFindStep =
  | { readonly type: 'query'; readonly text: string; readonly case: boolean }
  | { readonly type: 'next' }
  | { readonly type: 'previous' }
  | { readonly type: 'close' }

/** What a page asks of the person's terminals: the core does it on the daemon. */
export type TerminalIntent =
  /** List the daemon's terminals again (`TerminalsView.list`), as a host is about to show them. */
  | { readonly type: 'term.list' }
  /** Open the person's shell in `cwd` on the daemon, `cols` by `rows`, and show it. */
  | {
      readonly type: 'term.new'
      readonly cwd: string
      readonly cols: number
      readonly rows: number
    }
  /**
   * Show terminal `id` in place of the chat, sized `cols` by `rows`: the device the person is at
   * sizes the terminal, whichever opened it.
   */
  | {
      readonly type: 'term.show'
      readonly id: string
      readonly cols: number
      readonly rows: number
    }
  /** Back to the chat: the terminal runs on, unviewed here. */
  | { readonly type: 'term.hide' }
  /** What the person typed into the shown terminal, in order. */
  | { readonly type: 'term.keys'; readonly keys: readonly TerminalKey[] }
  /** The shown terminal's view is `cols` by `rows` now (a turn, the keyboard, a font size). */
  | { readonly type: 'term.size'; readonly cols: number; readonly rows: number }
  /** Rows to move the view through the history by, older below 0; null: back to the screen. */
  | { readonly type: 'term.scroll'; readonly by: number | null }
  /** End terminal `id`'s program and let go of it on the daemon, on every device. */
  | { readonly type: 'term.close'; readonly id: string }
  /** A step of the find in the shown terminal; the screen's `found` says where it stands. */
  | { readonly type: 'term.find'; readonly find: TerminalFindStep }
