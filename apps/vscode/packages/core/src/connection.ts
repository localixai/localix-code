/**
 * The daemon's process and the greeting: `initialize` when it starts, the protocol check, then
 * the list, usage and every open session resumed. An unexpected end restarts it after 1, 2, 4,
 * 8 and 16 seconds, each by one `timer` the core names (S9: nothing periodic), then gives up
 * with a retry the person can press.
 */
import type { A } from '@localix-acp/acp'
import type { ConnectionView } from '@localix-acp/contracts'
import type { RpcError } from '@localix-acp/rpc'
import { EMPTY_BUFFER, forgetPending } from '@localix-acp/rpc'

import type { HostEvent } from './api.ts'
import { daemonOf, PROTOCOL } from './daemon.ts'
import { fetchDraft } from './draft.ts'
import { dropHandovers } from './handover-answer.ts'
import { describe } from './errors.ts'
import { dropLaunches } from './launch.ts'
import { requestList } from './list.ts'
import { detachAll, resumeAll } from './open.ts'
import type { Tx } from './tx.ts'
import { call, effect, emit, log, setConn } from './tx.ts'

/** Seconds before each restart; after the last the daemon is left stopped. */
const BACKOFF = [1, 2, 4, 8, 16] as const
const STDERR_TAIL = 2000
/** Why a new chat waiting for its session failed when the daemon went away. */
const STOPPED = 'localixd stopped before the session was made.'

function setConnection(tx: Tx, change: Partial<ConnectionView>): void {
  emit(tx, { op: 'connection', connection: { ...tx.state.view.connection, ...change } })
}

function greet(tx: Tx): void {
  const params: A.InitializeRequest = {
    protocolVersion: 2,
    info: { name: tx.state.config.client.name, version: tx.state.config.client.version },
    capabilities: {
      elicitation: { form: {}, url: {} },
      _meta: { 'ai.localix/protocol': PROTOCOL },
    },
  }
  call(tx, 'initialize', params, { kind: 'initialize' })
}

export function onSpawned(tx: Tx): void {
  dropLaunches(tx, STOPPED)
  dropHandovers(tx)
  tx.state = { ...tx.state, peer: forgetPending(tx.state.peer), buffer: EMPTY_BUFFER }
  setConn(tx, { greeted: false, restarting: false, alive: true, replacing: false })
  setConnection(tx, { phase: 'starting', problem: null })
  greet(tx)
}

/** What to offer when the daemon speaks another protocol: the side that is behind updates. */
function mismatchProblem(version: string, newer: boolean) {
  return newer
    ? {
        title: `localixd ${version} needs a newer Localix ACP Client`,
        actions: ['update-extension', 'show-extension', 'logs'] as const,
      }
    : {
        title: `localixd ${version} is older than this extension needs`,
        actions: ['install', 'logs'] as const,
      }
}

function mismatch(tx: Tx, version: string, protocol: number | null): void {
  const said = protocol === null ? 'no protocol number' : `protocol ${protocol}`
  const detail = `This extension was built for protocol ${PROTOCOL} of localixd; localixd ${version} speaks ${said}. Update the one that is older.`
  log(tx, 'error', detail)
  const { title, actions } = mismatchProblem(version, protocol !== null && protocol > PROTOCOL)
  setConnection(tx, {
    phase: 'failed',
    daemon: protocol === null ? null : { version, protocol },
    problem: { title, detail, actions: [...actions] },
  })
}

export function onGreeted(tx: Tx, result: unknown): void {
  const info = daemonOf(result)
  if (!info || info.protocol !== PROTOCOL) {
    return mismatch(tx, info?.version ?? 'unknown', info?.protocol ?? null)
  }
  setConn(tx, { greeted: true, attempts: 0 })
  setConnection(tx, {
    phase: 'ready',
    daemon: { version: info.version, protocol: info.protocol },
    problem: null,
    harnesses: info.harnesses,
    denied: info.denied,
  })
  log(tx, 'info', `localixd ${info.version} (protocol ${info.protocol}) is ready`)
  requestList(tx)
  if (!info.denied.includes('usage.read')) {
    call(tx, '_ai.localix/usage/list', {}, { kind: 'usage' })
    call(tx, '_ai.localix/usage/watch', {}, { kind: 'watch' })
  }
  resumeAll(tx)
  fetchDraft(tx)
}

export function onGreetFailed(tx: Tx, error: RpcError): void {
  const detail = describe(error)
  log(tx, 'error', `initialize was refused: ${detail} [${error.code}]`)
  setConnection(tx, {
    phase: 'failed',
    problem: { title: 'localixd refused this client', detail, actions: ['retry', 'logs'] },
  })
}

export function onMissing(tx: Tx, event: Extract<HostEvent, { kind: 'missing' }>): void {
  setConn(tx, { restarting: false, alive: false, replacing: false })
  effect(tx, { kind: 'timer', at: null })
  const where = event.searched.length > 0 ? ` Looked in: ${event.searched.join(', ')}.` : ''
  setConnection(tx, {
    phase: 'missing',
    problem: {
      title: 'localixd is not installed',
      detail: `Localix ACP Client works through localixd, the Localix daemon.${where}`,
      actions: ['install', 'install-terminal', 'retry'],
    },
  })
}

/**
 * A shared daemon that ended on purpose (a new version taking over, `localixd stop`) ends every
 * client's `acp` with code 0. After a greeting that is a handover, not a crash: connect again at
 * once and quietly. A 0 before any greeting is a failure like any other, so it cannot loop.
 */
function handedOver(tx: Tx, event: Extract<HostEvent, { kind: 'exited' }>): boolean {
  return event.code === 0 && event.signal === null && tx.state.conn.greeted
}

function reconnect(tx: Tx): void {
  log(tx, 'info', 'localixd handed over; connecting again')
  setConn(tx, { greeted: false, restarting: false, alive: false })
  setConnection(tx, { phase: 'starting', problem: null })
  effect(tx, { kind: 'spawn' })
}

export function onExited(tx: Tx, event: Extract<HostEvent, { kind: 'exited' }>): void {
  dropLaunches(tx, STOPPED)
  dropHandovers(tx)
  tx.state = { ...tx.state, peer: forgetPending(tx.state.peer), buffer: EMPTY_BUFFER }
  detachAll(tx)
  if (tx.state.conn.replacing) {
    setConn(tx, { greeted: false, alive: false, replacing: false })
    return effect(tx, { kind: 'spawn' })
  }
  if (handedOver(tx, event)) return reconnect(tx)
  const how = event.signal ? `signal ${event.signal}` : `code ${event.code ?? 'unknown'}`
  const tail = event.stderr.slice(-STDERR_TAIL)
  log(tx, 'warn', `localixd ended (${how})${tail ? `: ${tail}` : ''}`)
  const attempts = tx.state.conn.attempts
  const wait = BACKOFF[attempts]
  const detail = tail.length > 0 ? tail : `It ended with ${how}.`
  if (wait === undefined) {
    setConn(tx, { greeted: false, restarting: false, alive: false })
    effect(tx, { kind: 'timer', at: null })
    return setConnection(tx, {
      phase: 'failed',
      problem: { title: 'localixd keeps stopping', detail, actions: ['retry', 'logs'] },
    })
  }
  setConn(tx, { greeted: false, restarting: true, alive: false, attempts: attempts + 1 })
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

export function onDue(tx: Tx): void {
  if (!tx.state.conn.restarting) return
  setConn(tx, { restarting: false })
  setConnection(tx, { phase: 'starting' })
  effect(tx, { kind: 'spawn' })
}

/** The person's retry: a running process is replaced, else one is started. */
export function onRetry(tx: Tx): void {
  const alive = tx.state.conn.alive
  setConn(tx, { restarting: false, attempts: 0, replacing: alive })
  effect(tx, { kind: 'timer', at: null })
  setConnection(tx, { phase: 'starting', problem: null })
  effect(tx, { kind: alive ? 'kill' : 'spawn' })
}
