/**
 * What the centre asks of localixd so the terminal shown is the one its front tab names: show
 * that one, hide the one shown when no tab wants a terminal, or nothing. A terminal still opening
 * in the main pane is left alone: its tab comes as it runs, and showing another meanwhile would let
 * it go. New Terminal opens its shell in a pane of its own (`asked-terminals.ts`) and hands it to
 * a tab once it runs, so it never waits on this pane.
 */

export type TerminalAsk = 'show' | 'hide' | null

export interface ShownNow {
  /** The terminal shown, once it has an id. */
  readonly id: string | null
  /** A new terminal is opening in the view. */
  readonly opening: boolean
  /** The new shell has answered before its tab joined the document row. */
  readonly adding?: boolean
}

export function terminalAsk(wanted: string | null, shown: ShownNow): TerminalAsk {
  if (shown.adding || shown.opening || wanted === shown.id) return null
  if (wanted !== null) return 'show'
  return shown.id === null ? null : 'hide'
}
