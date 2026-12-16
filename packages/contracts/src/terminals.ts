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
  /** What it told the person beyond its screen, kept until they type in it. */
  readonly told: TerminalTold
}

/**
 * What a terminal told the person beyond its screen and they have not answered by typing in it:
 * a command typed at its shell that ended while they were not looking (if it ran as long as
 * Settings › Terminal › Finished commands asks), a bell its program rang meanwhile, and the last
 * note its program asked to show them (OSC 9, OSC 777). Each is numbered from the core's one
 * count, so the same terminal telling again is news of its own.
 */
export interface TerminalTold {
  readonly command: UnseenCommand | null
  /** The number of the bell rung unseen; rung again before the person typed, it is the same. */
  readonly bell: number | null
  readonly note: { readonly n: number; readonly words: string } | null
}

/** A command that ended out of sight: its number, its exit code (null: not said), how long it ran. */
export interface UnseenCommand {
  readonly n: number
  readonly exit: number | null
  readonly ranMs: number
}

export const UNTOLD: TerminalTold = { command: null, bell: null, note: null }

/**
 * Where the shown terminal stands: being opened, on the daemon, being reached again on a new
 * connection (its last screen kept, nothing typed into it until the daemon's whole frame
 * comes), ended, or never reached.
 */
export type ShownTerminalAt =
  /** `asked`: this device's grant leaves a shell to the machine's owner, who is being asked on
   *  the machine now; the wait is theirs, not the shell's. */
  | { readonly at: 'opening'; readonly asked?: true }
  | { readonly at: 'running'; readonly id: string }
  | { readonly at: 'recovering'; readonly id: string }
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

/** The pane a page that has one shows its terminal in; a page of several names each its own. */
export const MAIN_PANE = 'main'

export interface TerminalsView {
  /** The daemon's terminals, oldest first; null until asked. */
  readonly list: readonly TerminalEntry[] | null
  /**
   * The terminal each pane shows, by the pane's key: each its own attach, frames, size, view of its
   * history and find. One terminal may show in two panes; it is viewed here while any shows it.
   */
  readonly panes: Readonly<Record<string, ShownTerminal>>
}

export const NO_TERMINALS: TerminalsView = { list: null, panes: {} }

/** The terminal pane `pane` shows, or none. */
export const shownIn = (view: TerminalsView, pane: string): ShownTerminal | null =>
  view.panes[pane] ?? null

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
  'term.looking',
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

/** The pane a terminal intent is about; none or null: the main pane (`MAIN_PANE`). */
type Pane = string | null

/** What a page asks of the person's terminals: the core does it on the daemon. */
export type TerminalIntent =
  /** List the daemon's terminals again (`TerminalsView.list`), as a host is about to show them. */
  | { readonly type: 'term.list' }
  /** Open the person's shell in `cwd` on the daemon, `cols` by `rows`, and show it. */
  | {
      readonly type: 'term.new'
      readonly pane?: Pane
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
      readonly pane?: Pane
      readonly id: string
      readonly cols: number
      readonly rows: number
    }
  /** Back to the chat: the terminal runs on, unviewed here. */
  | { readonly type: 'term.hide'; readonly pane?: Pane }
  /** What the person typed into the shown terminal, in order. */
  | { readonly type: 'term.keys'; readonly pane?: Pane; readonly keys: readonly TerminalKey[] }
  /** The shown terminal's view is `cols` by `rows` now (a turn, the keyboard, a font size). */
  | {
      readonly type: 'term.size'
      readonly pane?: Pane
      readonly cols: number
      readonly rows: number
    }
  /** Rows to move the view through the history by, older below 0; null: back to the screen. */
  | { readonly type: 'term.scroll'; readonly pane?: Pane; readonly by: number | null }
  /** End terminal `id`'s program and let go of it on the daemon, on every device. */
  | { readonly type: 'term.close'; readonly id: string }
  /** A step of the find in the shown terminal; the screen's `found` says where it stands. */
  | { readonly type: 'term.find'; readonly pane?: Pane; readonly find: TerminalFindStep }
  /**
   * Whether the person is at this window now (it is in front and has the keys): a terminal shown
   * in it is in sight, so a command that ends there is not news. A host that never says is looked at.
   */
  | { readonly type: 'term.looking'; readonly looking: boolean }
