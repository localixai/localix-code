/**
 * How a page reaches one computer of its account (TERM-150), the one owner of that for every host
 * that lists the account's computers (a browser, the phone app): a new connection at each call,
 * made once the computer's row says it is on its link (a computer away is waited for, never
 * tried). A computer that admits by the account is reached as it is, sealed to the key the relay
 * lists; one that admits by the account's log only once this device joined that log (`joined`).
 * Each end is told (`ended`), so the list is read again on the connection's own events. The byte
 * streams of every connection to it are one computer's (`carriers.ts`).
 */
import type { Computer } from '@localix-code/contracts'
import { admitsByLog } from '@localix-code/contracts'
import { ticketAhead, webCrypto, worthTrying } from '@localix-code/transport-relay'

import type { Opened } from './account-gate.ts'
import { carriersOf } from './carriers.ts'
import type { MachineWay } from './machine-window.ts'
import type { Transport } from './platform/port.ts'
import { relayConnect } from './relay-host.ts'

export interface ComputerReachDeps {
  readonly opened: Opened
  /** The computer's row once a read finds it on its link (`ComputerList.online`). */
  readonly row: (device: string) => Promise<Computer>
  /** Resolves once this device is in the account's log (`AccountGate.joined`). */
  readonly joined: Promise<unknown>
  /** This computer's own port to try before the relay, or none. */
  readonly local: string | null
  /** A connection ended. */
  readonly ended?: () => void
}

/**
 * The way the window reaches each computer: `device`, a new connection at each call. Before one is
 * needed, `prepare` renews a token that ran out and asks the ticket, which the next connection then
 * starts from; a computer that may be this one, reached on its own port with no ticket, is not
 * prepared for.
 */
export const computerReach =
  (deps: ComputerReachDeps) =>
  (device: string): MachineWay => {
    const tickets = ticketAhead(webCrypto, device)
    const { session } = deps.opened
    const streams = carriersOf(device)
    const fresh = (): Promise<void> =>
      Promise.resolve(session.refreshIfStale?.()).catch(() => undefined)
    return {
      relayed: true,
      prepare: async () => {
        if (deps.local !== null && worthTrying(device)) throw new Error('reached with no ticket')
        await fresh()
        await tickets.ask(session.reach())
      },
      connect: Object.assign(
        async (): Promise<Transport> => {
          const row = await deps.row(device)
          const byLog = admitsByLog(row)
          if (byLog) await deps.joined
          await fresh()
          return relayConnect({
            reach: session.reach,
            scope: session.scope,
            machine: device,
            local: deps.local,
            opened: session.opened,
            ahead: tickets.take,
            ...(byLog || row.noise === null ? {} : { byAccount: { noise: row.noise } }),
            streams,
            ...(deps.ended ? { ended: deps.ended } : {}),
          })()
        },
        { streams },
      ),
    }
  }
