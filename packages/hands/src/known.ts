/**
 * What the agent knows of a tab: the page it read whole, and the snapshot whose refs it gives.
 */
import type { Seen } from './changes.ts'

export interface Known {
  /** The page as it last read it whole; null when it read none. */
  readonly seen: Seen | null
  /** The epoch of the snapshot it last read, whose refs it gives. */
  readonly issued: string | null
}

/** A tab the agent has read nothing of. */
export const NOTHING_READ: Known = { seen: null, issued: null }
