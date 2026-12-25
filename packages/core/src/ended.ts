/**
 * What follows the daemon's connection ending (`recovery.ts` has the numbers): the host's own
 * process started again on its schedule, a shared daemon's handover answered by connecting at
 * once, and a connection to a machine through the relay tried again by why it ended: after a
 * wait, once a fresh token is there, or not by itself. A person's retry starts over.
 */
import { doubt, replaceLate } from './alive.ts'
import type { HostEvent } from './api.ts'
import { connectAt, connectNow, passing } from './connecting.ts'
import { STOPPED, setConnection } from './connection.ts'
import { connectDue, rang, releaseDue, silenceDue } from './due.ts'
import { dropHandovers } from './handover-answer.ts'
import { dropKept, dropLate } from './kept-asks.ts'
import { dropLaunches } from './launch.ts'
import { detachAll } from './open.ts'
import { FRESH_MS, release } from './presence.ts'
import type { Ended, Plan } from './recovery.ts'
import { BREAKS_LATELY, drawn, LOCAL_BACKOFF, REMOTE, remotePlan } from './recovery.ts'
import type { Tx } from './tx.ts'
import { effect, forgetCalls, log, setConn } from './tx.ts'
import { tasksLost } from './tasks/index.ts'

const STDERR_TAIL = 2000

/** How long after a return an end still is of the time away: a dead socket says so late. */
const RETURNED_MS = 5_000

/** What an ended connection leaves: nothing greeted, alive or doubted. */
const DOWN = {
  greeted: false,
  greetedAt: null,
  alive: false,
  replacing: false,
  doubted: null,
  askedAt: null,
  saidAt: null,
  busy: false,
} as const

type Exited = Extract<HostEvent, { kind: 'exited' }>

/**
 * A shared daemon that ended on purpose (a new version taking over, `localixd stop`) ends every
 * client's `acp` with code 0. After a greeting that is a handover, not a crash: connect again at
 * once and quietly. A 0 before any greeting is a failure like any other, so it cannot loop.
 */
function handedOver(tx: Tx, event: Exited): boolean {
  return event.code === 0 && event.signal === null && tx.state.conn.greeted
}

/** The host's own process ended: started again after 1, 2, 4, 8, 16 s, then left stopped. */
function processEnded(tx: Tx, event: Exited): void {
  const how = event.signal ? `signal ${event.signal}` : `code ${event.code ?? 'unknown'}`
  const tail = event.stderr.slice(-STDERR_TAIL)
  log(tx, 'warn', `localixd ended (${how})${tail ? `: ${tail}` : ''}`)
  const attempts = tx.state.conn.attempts
  const wait = LOCAL_BACKOFF[attempts]
  const detail = tail.length > 0 ? tail : `It ended with ${how}.`
  if (wait === undefined) {
    setConn(tx, { ...DOWN, retryAt: null, exhausted: true })
    return setConnection(tx, {
      phase: 'failed',
      problem: { title: 'localixd keeps stopping', detail, actions: ['retry', 'logs'] },
    })
  }
  const retryAt = tx.now + wait * 1000
  setConn(tx, { ...DOWN, retryAt, exhausted: false, attempts: attempts + 1 })
  setConnection(tx, {
    phase: 'stopped',
    problem: {
      title: `localixd stopped; starting it again in ${wait} s`,
      detail,
      actions: ['retry', 'logs'],
    },
  })
}

/** What counts against the connection, with this end: a stream that held starts it all over. */
function counted(tx: Tx, ended: Ended) {
  const { conn } = tx.state
  const held = conn.greetedAt !== null && tx.now - conn.greetedAt >= REMOTE.steady
  const since = held
    ? { attempts: 0, breaks: 0, refused: 0 }
    : {
        attempts: conn.greetedAt === null ? conn.attempts : conn.climbed,
        breaks: conn.breaks,
        refused: conn.refused,
      }
  const broken = COUNTED[ended.kind] ?? null
  const lately = conn.broke.filter((moment) => tx.now - moment < BREAKS_LATELY.within)
  const more = { breaks: broken === 'breaks' ? 1 : 0, refused: broken === 'refused' ? 1 : 0 }
  return {
    attempts: since.attempts,
    breaks: since.breaks + more.breaks,
    refused: since.refused + more.refused,
    broke: more.breaks === 1 ? [...lately, tx.now].slice(-2 * BREAKS_LATELY.most) : lately,
  }
}

/** The ends that count in a row on their own, beside the tries. */
const COUNTED: { readonly [K in Ended['kind']]?: 'breaks' | 'refused' } = {
  broken: 'breaks',
  storage: 'breaks',
  authentication: 'refused',
}

/** A connection to a machine through the relay ended, saying why. */
function remoteEnded(tx: Tx, event: Exited, ended: Ended, doubted: boolean): void {
  const detail = event.stderr.slice(-STDERR_TAIL)
  log(tx, 'warn', `the machine's connection ended (${ended.kind})${detail ? `: ${detail}` : ''}`)
  const { returnedAt, shown } = tx.state.conn
  const count = counted(tx, ended)
  if (count.broke.length === BREAKS_LATELY.most && count.breaks > 0)
    log(tx, 'warn', `the machine's connection broke off ${String(count.broke.length)} times lately`)
  const plan = remotePlan({
    ended,
    detail,
    attempts: count.attempts,
    breaks: count.breaks,
    lately: count.broke.length,
    returned: doubted || (returnedAt !== null && tx.now - returnedAt < RETURNED_MS),
    most: shown ? REMOTE.most : REMOTE.hidden,
  })
  setConn(tx, {
    ...DOWN,
    ...count,
    far: true,
    exhausted: false,
    chance: ended.chance,
    floor: ended.retryAfter === null ? 0 : tx.now + ended.retryAfter * 1000,
  })
  const plans: { readonly [K in Plan['kind']]: (plan: Extract<Plan, { kind: K }>) => void } = {
    after: ({ wait }) => {
      setConn(tx, { attempts: count.attempts + 1 })
      if (wait <= 0) connectNow(tx, detail)
      else connectAt(tx, tx.now + wait, detail)
    },
    on_token: () => {
      setConn(tx, { retryAt: null, awaiting: 'token' })
      passing(tx, 'token', detail)
    },
    stop: ({ phase, problem }) => {
      setConn(tx, { retryAt: null, awaiting: null, downAt: null })
      dropKept(tx)
      setConnection(tx, { phase, problem })
    },
  }
  ;(plans[plan.kind] as (plan: Plan) => void)(plan)
}

export function onExited(tx: Tx, event: Exited): void {
  const { doubted, replacing } = tx.state.conn
  dropLaunches(tx, STOPPED)
  dropHandovers(tx)
  forgetCalls(tx)
  tasksLost(tx)
  detachAll(tx, tx.state.conn.far)
  setConnection(tx, { recovering: false })
  setConn(tx, { listStage: null })
  if (replacing) {
    setConn(tx, DOWN)
    return connectNow(tx)
  }
  if (event.ended) return remoteEnded(tx, event, event.ended, doubted !== null)
  if (handedOver(tx, event)) {
    log(tx, 'info', 'localixd handed over; connecting again')
    setConn(tx, DOWN)
    return connectNow(tx)
  }
  processEnded(tx, event)
}

/** The one timer rang (`due.ts`): whatever is due is done. One that rang long after its moment says
 *  that the device slept with the page in view, which no event of the page told. */
export function onDue(tx: Tx): void {
  const slept = rang(tx) >= FRESH_MS
  if (slept) setConn(tx, { returnedAt: tx.now })
  const due = (moment: number | null): boolean => moment !== null && tx.now >= moment
  if ((slept && tx.state.conn.far) || due(silenceDue(tx.state))) doubt(tx, slept)
  replaceLate(tx)
  if (due(releaseDue(tx.state))) release(tx)
  dropLate(tx)
  if (due(connectDue(tx.state))) connectNow(tx)
}

/**
 * A fresh token is there: a connection that waited for one is made again. One refused though it was
 * fresh (the relay's own keys or clock) is not asked for in a circle: each further one waits longer.
 */
export function onToken(tx: Tx): void {
  const { awaiting, refused, chance } = tx.state.conn
  if (awaiting !== 'token') return
  if (refused <= 1) return connectNow(tx)
  connectAt(tx, tx.now + REMOTE.first + drawn(refused, chance))
}

/** The person's retry: a running process is replaced, else one is started. */
export function onRetry(tx: Tx): void {
  const { alive } = tx.state.conn
  setConn(tx, {
    retryAt: null,
    awaiting: null,
    floor: 0,
    attempts: 0,
    climbed: 0,
    breaks: 0,
    broke: [],
    refused: 0,
    doubted: null,
    askedAt: null,
    exhausted: false,
    replacing: alive,
  })
  setConnection(tx, { phase: 'starting', problem: null })
  effect(tx, { kind: alive ? 'kill' : 'spawn' })
}
