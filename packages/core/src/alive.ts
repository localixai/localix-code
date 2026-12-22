/**
 * Whether a connection that has a reason to be doubted is alive (TERM-150, finding 21). A stream
 * can go dead with no close: a phone's browser put to sleep, a network that changed under it. The
 * page cannot tell until it asks, and asks only when it has a reason (the page shown again, the
 * network back, the page thawed: the host's `wake`), never on a period (S9). It asks once:
 * `_ai.localix/daemon/info`, which localixd answers every connection (a refusal for a device that
 * does not manage the machine is an answer too), with one `timer` for its one due moment. An
 * answer leaves the connection as it is. None by then: the stream is treated as closed and goes
 * the way a close goes, made again at once (`replacing`), the chats and the list read anew.
 */
import { setConnection } from './connection.ts'
import type { Answers } from './answers.ts'
import type { Tx } from './tx.ts'
import { call, effect, log, setConn } from './tx.ts'

/** The longest a doubted connection has to answer: a round trip through the relay on a poor
 *  network, and no longer, since a person is looking at the window while it runs. */
export const ALIVE_MS = 2_000

/** The shortest: a phone's radio waking with the app, and a page busy drawing as it is shown. */
export const ALIVE_MIN_MS = 800

/** How long a connection made in `made` ms (spawned to greeted; null, not known) has to answer.
 *  Waiting longer than a new connection takes to make never pays: one answered late costs only
 *  a reconnect, one dead costs the whole wait before the reconnect even starts. */
export const aliveWait = (made: number | null): number =>
  Math.min(ALIVE_MS, Math.max(ALIVE_MIN_MS, made ?? ALIVE_MS))

/** How long a freshly spawned connection has to finish its handshake before a wake treats it as
 *  hung: long enough for TLS, OAuth and Noise over a slow mobile link after sleep. */
export const HANDSHAKE_ALIVE_MS = 8_000

/** The host has a reason to doubt the connection: wakes a sleeping retry immediately, bounds a
 *  stuck mid-connect handshake, or asks a live connection to prove it still answers. */
export function onWake(tx: Tx): void {
  const { conn } = tx.state
  if (
    conn.restarting ||
    (conn.awaiting === 'network' && conn.online) ||
    (conn.exhausted && conn.online)
  ) {
    setConn(tx, {
      restarting: false,
      awaiting: null,
      exhausted: false,
      attempts: 0,
      climbed: 0,
      doubted: null,
    })
    effect(tx, { kind: 'timer', at: null })
    setConnection(tx, { phase: 'starting', problem: null })
    return effect(tx, { kind: 'spawn' })
  }
  if (!conn.alive || tx.state.view.connection.phase === 'failed') return
  if (conn.doubted !== null) {
    if (tx.now >= conn.doubted) aliveDue(tx)
    return
  }
  if (conn.greeted) call(tx, '_ai.localix/daemon/info', {}, { kind: 'alive' })
  const made =
    conn.greetedAt !== null && conn.spawnedAt !== null ? conn.greetedAt - conn.spawnedAt : null
  const deadline = conn.greeted
    ? tx.now + aliveWait(made)
    : Math.max(tx.now + ALIVE_MS, (conn.spawnedAt ?? tx.now) + HANDSHAKE_ALIVE_MS)
  setConn(tx, { doubted: deadline })
  effect(tx, { kind: 'timer', at: deadline })
}

/** The connection answered: no longer doubted. */
function answered(tx: Tx): void {
  if (tx.state.conn.doubted === null) return
  setConn(tx, { doubted: null })
  effect(tx, { kind: 'timer', at: null })
}

export const ALIVE_ANSWERS: Pick<Answers, 'alive'> = {
  alive: { ok: (tx) => answered(tx), fail: (tx) => answered(tx) },
}

/** The due moment came: a doubted connection that did not answer is closed and made again. A
 *  host's timer may ring a little before the clock reaches the moment (a browser's by up to a
 *  millisecond): it is armed again for what is left, since nothing else would end the doubt.
 *  Whether the moment was the doubt's. */
export function aliveDue(tx: Tx): boolean {
  const { doubted, alive } = tx.state.conn
  if (doubted === null || !alive || tx.state.view.connection.phase === 'failed') return false
  if (tx.now < doubted) {
    effect(tx, { kind: 'timer', at: doubted })
    return true
  }
  log(tx, 'warn', 'the machine did not answer; connecting again')
  setConn(tx, { doubted: null, replacing: true })
  setConnection(tx, { phase: 'starting', problem: null })
  effect(tx, { kind: 'kill' })
  return true
}
