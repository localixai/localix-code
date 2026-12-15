/**
 * What the centre asks of localixd so the terminal shown is the one its front tab names: show
 * that one, hide the one shown when no tab wants a terminal, or nothing. A terminal still opening
 * is left alone: it was asked for here (New Terminal) and its tab comes as it runs; showing another
 * meanwhile would let it go, and the daemon's answer would then end it.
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
