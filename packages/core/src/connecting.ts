/**
 * The one way to a new connection (`ended.ts`, `presence.ts`): made now, or waited for. One that may
 * not be made now (a hidden page nothing holds, no network) stands due and is made when it may be.
 * While it is waited for the page shows what it had (`Problem.passing`).
 */
import { setConnection } from './connection.ts'
import { wanted } from './due.ts'
import type { Tx } from './tx.ts'
import { effect, setConn } from './tx.ts'

const PASSING = {
  dropped: 'The connection to the machine dropped; connecting again',
  network: 'Offline; connecting again once the network is back',
  token: 'Refreshing connection…',
} as const

/** The page is told the connection is down and mends by itself. */
export function passing(tx: Tx, why: keyof typeof PASSING, detail = ''): void {
  if (tx.state.conn.downAt === null) setConn(tx, { downAt: tx.now })
  setConnection(tx, {
    phase: 'stopped',
    problem: { title: PASSING[why], detail, actions: ['retry'], passing: true },
  })
}

/** Waits until `at`, or until a connection may be made. */
export function connectAt(tx: Tx, at: number, detail = ''): void {
  setConn(tx, { retryAt: at, awaiting: null })
  passing(tx, tx.state.conn.online ? 'dropped' : 'network', detail)
}

/** Makes the next connection now; one that may not be made yet stands due. */
export function connectNow(tx: Tx, detail = ''): void {
  const { floor, far } = tx.state.conn
  if (far && (!wanted(tx.state) || tx.now < floor)) return connectAt(tx, tx.now, detail)
  if (far && tx.state.conn.downAt === null) setConn(tx, { downAt: tx.now })
  setConn(tx, { retryAt: null, awaiting: null, exhausted: false })
  setConnection(tx, { phase: 'starting', problem: null })
  effect(tx, { kind: 'spawn' })
}
