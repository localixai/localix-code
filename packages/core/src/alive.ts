/**
 * Whether a connection that has a reason to be doubted is alive (TERM-150, finding 21). A stream
 * can go dead with no close: a phone's browser put to sleep, a network that changed under it. The
 * page cannot tell until it asks, and asks only when it has a reason: the page came back
 * (`presence.ts`), the machine said nothing for longer than a live one is left alone, or a message
 * went and nothing came (`due.ts`). It asks once: `_ai.localix/daemon/info`, which localixd answers
 * every connection (a refusal for a device that does not manage the machine is an answer too).
 * An answer leaves the connection as it is. None by then: the stream is treated as closed
 * and goes the way a close goes, made again at once (`replacing`), the chats and the list read anew.
 * After a real absence the host also makes ready for a new connection beside the question
 * (`prepare`: a fresh token, a ticket). That being ready says the radio is awake and the relay
 * answers, so a machine that said nothing by then is not waited for longer.
 */
import { setConnection } from './connection.ts'
import type { Answers } from './answers.ts'
import type { HostEvent } from './api.ts'
import type { Tx } from './tx.ts'
import { call, effect, log, setConn } from './tx.ts'

/** The longest a doubted connection has to answer: a round trip through the relay on a poor
 *  network, and no longer, since a person is looking at the window while it runs. */
export const ALIVE_MS = 2_000

/** The shortest: a phone's radio waking with the app, and a page busy drawing as it is shown. */
export const ALIVE_MIN_MS = 800

/** The shortest once the way to the relay proved awake (`prepared`). */
const PREPARED_MIN_MS = 300

/** How long nothing at all may move while much of what was said waits to go: an answer is behind
 *  it, and the machine makes room for more only as it takes it. */
const BUSY_MS = 8_000

/** How long a connection made in `made` ms (spawned to greeted; null, not known) has to answer.
 *  Waiting longer than a new connection takes to make never pays: one answered late costs only
 *  a reconnect, one dead costs the whole wait before the reconnect even starts. */
export const aliveWait = (made: number | null): number =>
  Math.min(ALIVE_MS, Math.max(ALIVE_MIN_MS, made ?? ALIVE_MS))

/** How long a freshly spawned connection has to finish its handshake before a return treats it as
 *  hung: long enough for TLS, OAuth and Noise over a slow mobile link after sleep. */
export const HANDSHAKE_ALIVE_MS = 8_000

/** Asks the connection whether it is alive, once however many reasons come; with `prepare`, the
 *  host makes ready for a new one meanwhile. */
export function doubt(tx: Tx, prepare: boolean): void {
  const { conn } = tx.state
  if (!conn.alive || conn.replacing || tx.state.view.connection.phase === 'failed') return
  if (conn.doubted !== null) return
  if (!conn.greeted) {
    const hung = (conn.spawnedAt ?? tx.now) + HANDSHAKE_ALIVE_MS
    return setConn(tx, { doubted: Math.max(tx.now + ALIVE_MS, hung), askedAt: tx.now })
  }
  call(tx, '_ai.localix/daemon/info', {}, { kind: 'alive' })
  const made =
    conn.greetedAt !== null && conn.spawnedAt !== null ? conn.greetedAt - conn.spawnedAt : null
  const wait = conn.busy ? BUSY_MS : aliveWait(made)
  setConn(tx, { doubted: tx.now + wait, askedAt: tx.now, saidAt: null })
  if (prepare && conn.far) effect(tx, { kind: 'prepare' })
}

/** The daemon said something. It ends no doubt: a page that thaws first reads what a stream dead
 *  since then had brought. But an answer may be behind it, so a doubt waits a little on after
 *  each: what a dead stream left is read at once, and only a live one goes on. */
export function heard(tx: Tx, wait = ALIVE_MIN_MS): void {
  const { doubted, askedAt, greeted, busy } = tx.state.conn
  const waits =
    doubted === null || askedAt === null || !greeted
      ? doubted
      : Math.max(doubted, tx.now + (busy ? BUSY_MS : wait))
  setConn(tx, { heardAt: tx.now, saidAt: null, doubted: waits })
}

/** Bytes moved: a part of a long message came, or room was made for more of one that goes. */
export function onMoved(tx: Tx, event: Extract<HostEvent, { kind: 'moved' }>): void {
  if (!tx.state.conn.alive || tx.state.conn.replacing) return
  setConn(tx, { busy: event.busy })
  if (event.came) heard(tx, ALIVE_MS)
}

/** The host is ready for a new connection: a stream asked long enough ago is not waited for. */
export function onPrepared(tx: Tx): void {
  const { doubted, askedAt, greeted, busy } = tx.state.conn
  if (doubted === null || askedAt === null || !greeted || busy) return
  setConn(tx, { doubted: Math.min(doubted, Math.max(tx.now, askedAt + PREPARED_MIN_MS)) })
  replaceLate(tx)
}

const answered = (tx: Tx): void => setConn(tx, { doubted: null, askedAt: null })

export const ALIVE_ANSWERS: Pick<Answers, 'alive'> = { alive: { ok: answered, fail: answered } }

/** A doubted connection that did not answer by its moment is closed and made again. */
export function replaceLate(tx: Tx): void {
  const { doubted, alive } = tx.state.conn
  if (doubted === null || tx.now < doubted || !alive) return
  if (tx.state.view.connection.phase === 'failed') return
  log(tx, 'warn', 'the machine did not answer; connecting again')
  setConn(tx, { doubted: null, askedAt: null, replacing: true })
  setConnection(tx, { phase: 'starting', problem: null })
  effect(tx, { kind: 'kill' })
}
