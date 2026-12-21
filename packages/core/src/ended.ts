/**
 * What follows the daemon's connection ending (`recovery.ts` has the numbers): the host's own
 * process started again on its schedule, a shared daemon's handover answered by connecting at
 * once, and a connection to a machine through the relay tried again by why it ended: after a
 * wait, once the network or a fresh token is there, or not by itself. One `timer` at a time, for
 * one known moment (S9: nothing periodic); a person's retry starts over.
 */
import { aliveDue } from './alive.ts'
import type { HostEvent } from './api.ts'
import { STOPPED, setConnection } from './connection.ts'
import { dropHandovers } from './handover-answer.ts'
import { dropLaunches } from './launch.ts'
import { detachAll } from './open.ts'
import type { Ended, Plan } from './recovery.ts'
import { LOCAL_BACKOFF, REMOTE, remotePlan } from './recovery.ts'
import type { Tx } from './tx.ts'
import { effect, forgetCalls, log, setConn } from './tx.ts'
import { tasksLost } from './tasks/index.ts'

const STDERR_TAIL = 2000

type Exited = Extract<HostEvent, { kind: 'exited' }>

/**
 * A shared daemon that ended on purpose (a new version taking over, `localixd stop`) ends every
 * client's `acp` with code 0. After a greeting that is a handover, not a crash: connect again at
 * once and quietly. A 0 before any greeting is a failure like any other, so it cannot loop.
 */
function handedOver(tx: Tx, event: Exited): boolean {
  return event.code === 0 && event.signal === null && tx.state.conn.greeted
}

function reconnect(tx: Tx): void {
  log(tx, 'info', 'localixd handed over; connecting again')
  setConn(tx, {
    greeted: false,
    greetedAt: null,
    restarting: false,
    alive: false,
    doubted: null,
    exhausted: false,
  })
  setConnection(tx, { phase: 'starting', problem: null })
  effect(tx, { kind: 'spawn' })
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
    setConn(tx, {
      greeted: false,
      greetedAt: null,
      restarting: false,
      alive: false,
      doubted: null,
      exhausted: true,
    })
    effect(tx, { kind: 'timer', at: null })
    return setConnection(tx, {
      phase: 'failed',
      problem: { title: 'localixd keeps stopping', detail, actions: ['retry', 'logs'] },
    })
  }
  setConn(tx, {
    greeted: false,
    greetedAt: null,
    restarting: true,
    alive: false,
    doubted: null,
    exhausted: false,
    attempts: attempts + 1,
  })
  effect(tx, { kind: 'timer', at: tx.now + wait * 1000 })
  setConnection(tx, {
    phase: 'stopped',
    problem: {
      title: `localixd stopped; starting it again in ${wait} s`,
      detail,
      actions: ['retry', 'logs'],
    },
  })
}

/** Tries since the connection last held: a connection that held `REMOTE.steady` starts over. */
function climbed(tx: Tx): number {
  const { greetedAt, attempts, climbed: before } = tx.state.conn
  if (greetedAt === null) return attempts
  return tx.now - greetedAt >= REMOTE.steady ? 0 : before
}

/** A connection to a machine through the relay ended, saying why. */
function remoteEnded(tx: Tx, event: Exited, ended: Ended, doubted: boolean): void {
  const detail = event.stderr.slice(-STDERR_TAIL)
  log(tx, 'warn', `the machine's connection ended (${ended.kind})${detail ? `: ${detail}` : ''}`)
  const attempts = climbed(tx)
  const asked = { attempts, ended, online: tx.state.conn.online, detail, doubted }
  const plan = remotePlan(asked)
  const down = {
    greeted: false,
    alive: false,
    greetedAt: null,
    doubted: null,
    exhausted: false,
    attempts,
  } as const
  const waits: { readonly [K in Plan['kind']]: (plan: Extract<Plan, { kind: K }>) => void } = {
    after: ({ wait }) => {
      if (wait <= 0) {
        // Nothing to wait for: made again in this step, not a timer's turn later.
        setConn(tx, { ...down, restarting: false, awaiting: null, attempts: attempts + 1 })
        effect(tx, { kind: 'timer', at: null })
        setConnection(tx, { phase: 'starting', problem: null })
        return effect(tx, { kind: 'spawn' })
      }
      setConn(tx, { ...down, restarting: true, awaiting: null, attempts: attempts + 1 })
      effect(tx, { kind: 'timer', at: tx.now + wait })
      setConnection(tx, {
        phase: 'stopped',
        problem: {
          title: 'The connection to the machine dropped; connecting again',
          detail,
          actions: ['retry'],
          passing: true,
        },
      })
    },
    on_network: () => {
      setConn(tx, { ...down, restarting: false, awaiting: 'network' })
      effect(tx, { kind: 'timer', at: null })
      setConnection(tx, {
        phase: 'stopped',
        problem: {
          title: 'Offline; connecting again once the network is back',
          detail,
          actions: ['retry'],
          passing: true,
        },
      })
    },
    on_token: () => {
      setConn(tx, { ...down, restarting: false, awaiting: 'token' })
      effect(tx, { kind: 'timer', at: null })
      setConnection(tx, {
        phase: 'stopped',
        problem: {
          title: 'Refreshing connection…',
          detail,
          actions: ['retry'],
          passing: true,
        },
      })
    },
    stop: ({ phase, problem }) => {
      setConn(tx, { ...down, restarting: false, awaiting: null })
      effect(tx, { kind: 'timer', at: null })
      setConnection(tx, { phase, problem })
    },
  }
  ;(waits[plan.kind] as (plan: Plan) => void)(plan)
}

export function onExited(tx: Tx, event: Exited): void {
  const hadDoubt = tx.state.conn.doubted !== null
  dropLaunches(tx, STOPPED)
  dropHandovers(tx)
  forgetCalls(tx)
  tasksLost(tx)
  detachAll(tx)
  setConnection(tx, { recovering: false })
  setConn(tx, { listStage: null })
  if (tx.state.conn.replacing) {
    setConn(tx, {
      greeted: false,
      greetedAt: null,
      alive: false,
      replacing: false,
      doubted: null,
      attempts: climbed(tx),
    })
    if (hadDoubt) effect(tx, { kind: 'timer', at: null })
    return effect(tx, { kind: 'spawn' })
  }
  if (event.ended) return remoteEnded(tx, event, event.ended, hadDoubt)
  if (handedOver(tx, event)) {
    if (hadDoubt) effect(tx, { kind: 'timer', at: null })
    return reconnect(tx)
  }
  processEnded(tx, event)
}

/** Connects again now: the wait is over, or what it waited for came. */
function startAgain(tx: Tx): void {
  setConn(tx, { restarting: false, awaiting: null, exhausted: false })
  setConnection(tx, { phase: 'starting' })
  effect(tx, { kind: 'spawn' })
}

export function onDue(tx: Tx): void {
  if (aliveDue(tx)) return
  if (tx.state.conn.restarting) startAgain(tx)
}

/** The network went away or came back: a wait for it ends, and a drop while away waits for it. */
export function onNetwork(tx: Tx, event: Extract<HostEvent, { kind: 'network' }>): void {
  setConn(tx, { online: event.online })
  if (!event.online) return
  if (tx.state.conn.awaiting === 'network') return startAgain(tx)
  if (tx.state.conn.exhausted) {
    setConn(tx, { exhausted: false, attempts: 0, climbed: 0 })
    setConnection(tx, { phase: 'starting', problem: null })
    effect(tx, { kind: 'spawn' })
  }
}

/** A fresh token is there: a connection that waited for one is made again. */
export function onToken(tx: Tx): void {
  if (tx.state.conn.awaiting === 'token') startAgain(tx)
}

/** The person's retry: a running process is replaced, else one is started. */
export function onRetry(tx: Tx): void {
  const alive = tx.state.conn.alive
  setConn(tx, {
    restarting: false,
    attempts: 0,
    climbed: 0,
    awaiting: null,
    doubted: null,
    exhausted: false,
    replacing: alive,
  })
  effect(tx, { kind: 'timer', at: null })
  setConnection(tx, { phase: 'starting', problem: null })
  effect(tx, { kind: alive ? 'kill' : 'spawn' })
}
