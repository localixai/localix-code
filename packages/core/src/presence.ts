/**
 * What the core does as the host's page comes and goes (TERM-160). Shown again after a while, or on
 * another network, a live connection is asked whether it is alive, and one waited for is made now:
 * a pause is for a page nobody looks at. A short look away asks nothing when the machine was heard
 * a moment ago; after a longer one what was heard may be what the page had not read yet. Hidden,
 * the page of a machine reached over a network makes no connection that nothing holds (`due.ts`,
 * `wanted`): the one that stands is kept, and one that ends is made again when the page is shown. A return never forgets how often the connection failed, only how long it
 * was to wait; a wait the relay asked for is kept.
 */
import { doubt } from './alive.ts'
import type { HostEvent } from './api.ts'
import type { Conn, Hold } from './conn.ts'
import { setConnection } from './connection.ts'
import { connectNow, passing } from './connecting.ts'
import { wanted } from './due.ts'
import { BREAKS_TOLD } from './recovery.ts'
import type { Tx } from './tx.ts'
import { setConn } from './tx.ts'

/** A machine heard this lately is not asked: the person only looked away. */
export const FRESH_MS = 10_000

type Presence = Extract<HostEvent, { kind: 'presence' }>

/** The page came back to a connection that ended: made now, whatever the pause was. */
function goOn(tx: Tx, back: boolean): void {
  const { conn } = tx.state
  if (conn.alive || !wanted(tx.state)) return
  // One the person was told of is tried once more, without a word, each time they come back.
  if (back && conn.breaks >= BREAKS_TOLD && conn.awaiting === null) return connectNow(tx)
  // A process that kept stopping starts over: the person may have mended what stopped it.
  if (conn.exhausted) {
    setConn(tx, { attempts: 0, climbed: 0 })
    return connectNow(tx)
  }
  if (conn.retryAt !== null) connectNow(tx)
}

/** What the moment means beside what the connection knew of the page. */
function meant({ shown, online, away, moved }: Presence, conn: Conn) {
  const back = shown && (!conn.shown || away > 0)
  const changed = moved || (online && !conn.online)
  return { back, changed, returned: (back && away >= FRESH_MS) || changed }
}

/** The page's moment, with no connection: the next one is made now, or waits for the network. */
function whileDown(tx: Tx, { shown, online }: Presence, back: boolean, changed: boolean): void {
  const { conn } = tx.state
  if (!online && conn.retryAt !== null && conn.far) passing(tx, 'network')
  if (shown || changed) goOn(tx, back || changed)
}

export function onPresence(tx: Tx, event: Presence): void {
  const { shown, online } = event
  const { conn } = tx.state
  const { back, changed, returned } = meant(event, conn)
  setConn(tx, {
    shown,
    online,
    ...(shown ? { released: false } : {}),
    ...(returned ? { returnedAt: tx.now } : {}),
  })
  if (shown && tx.state.view.connection.lost === true) setConnection(tx, { lost: false })
  if (!conn.alive) return whileDown(tx, event, back, changed)
  const stale = tx.now - conn.heardAt >= FRESH_MS
  if (!online || !wanted(tx.state) || !(returned || (shown && stale))) return
  doubt(tx, returned && event.front !== false)
}

/** Something holds a hidden page's connection, or lets it go. The person's answer goes out now. */
export function onHolds(tx: Tx, why: Hold, on: boolean): void {
  const rest = tx.state.conn.holds.filter((each) => each !== why)
  setConn(tx, { holds: on ? [...rest, why] : rest })
  if (on && NOW[why]) goOn(tx, false)
}

/** Whether what holds the connection cannot wait out a pause. */
const NOW: { readonly [W in Hold]: boolean } = { host: false, work: false, answer: true }

/** A hidden page's connection was down too long to be held for work: what is kept up for it
 *  outside the page lets go, and the page connects when it is shown. */
export function release(tx: Tx): void {
  setConn(tx, { released: true })
  setConnection(tx, { lost: true })
}
