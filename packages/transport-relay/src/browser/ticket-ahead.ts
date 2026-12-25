/**
 * A ticket asked before the connection that uses it (TERM-160): while the old stream is asked
 * whether it is alive, the page gets the next one's ticket, and with it a fresh token, the relay's
 * address and an open connection to it. A ticket holds nothing at the relay, says nothing to the
 * machine and is good for one socket within its short life, so one that was not needed is let go.
 * Its age is counted by the wall clock, since a page may be frozen between the two.
 */
import type { Crypto } from '../crypto/port.ts'
import type { Given, Reach } from './relay.ts'
import { ticket } from './relay.ts'

/** How much of a ticket's life is left for the socket to open with it, at the least. */
const LEFT_MS = 10_000

export interface TicketAhead {
  /** Asks a ticket to `machine`, unless a good one is held; settles once it is there. */
  readonly ask: (reach: Reach) => Promise<void>
  /** The ticket held or on its way, once; null when there is none, or it is too old to use. */
  readonly take: () => Promise<Given> | null
}

interface Held {
  readonly given: Promise<Given>
  /** Until when it may be used; null while it is on its way. */
  until: number | null
}

/** The tickets of one machine, one at a time. */
export function ticketAhead(
  crypto: Pick<Crypto, 'sha256'>,
  machine: string,
  now: () => number = Date.now,
): TicketAhead {
  let held: Held | null = null
  const good = (one: Held | null): one is Held =>
    one !== null && (one.until === null || now() < one.until)
  return {
    ask: async (reach) => {
      if (!good(held)) {
        const mine: Held = {
          given: ticket(crypto, reach, { purpose: 'connect', device: machine }),
          until: null,
        }
        held = mine
        const asked = now()
        mine.given.then(
          ({ ticket: { expiresIn } }) => {
            mine.until = asked + expiresIn * 1000 - LEFT_MS
          },
          () => {
            if (held === mine) held = null
          },
        )
      }
      await held?.given
    },
    take: () => {
      const taken = good(held) ? held.given : null
      held = null
      return taken
    },
  }
}
