/**
 * What the agent knows of a tab: the page it read whole, the snapshot whose refs it gives, and the
 * picture whose places it names.
 */
import type { Seen } from './changes.ts'
import type { Lies } from './page.ts'

export interface Known {
  /** The page as it last read it whole; null when it read none. */
  readonly seen: Seen | null
  /** The epoch of the snapshot it last read, whose refs it gives. */
  readonly issued: string | null
  /** How the picture it last saw lies on the page's view; null with none. */
  readonly lies: Lies | null
}

/** What an agent last read of each tab, by its key: kept by a host whose every call has ports of its
 *  own. */
export class Reads {
  known = new Map<string, Known>()
}

/** A tab the agent has read nothing of. */
export const NOTHING_READ: Known = { seen: null, issued: null, lies: null }

/** A point `at X,Y` of the last picture, as the page's view has it. */
export function inTheView(point: string, lies: Lies | null): string {
  const [, x = '0', y = '0'] = /^at ([\d.]+),([\d.]+)$/.exec(point) ?? []
  if (lies === null) return point
  const place = (from: number, n: string) => Math.round((from + Number(n) * lies.scale) * 10) / 10
  return `at ${place(lies.x, x)},${place(lies.y, y)}`
}
