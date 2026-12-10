/**
 * The daemon's process and the greeting: the host connects when it starts (the SDK's `connect`
 * sends `initialize` and checks the protocol), then the list, usage and every open session
 * resumed. An unexpected end restarts it after 1, 2, 4, 8 and 16 seconds, each by one `timer` the
 * core names (S9: nothing periodic), then gives up with a retry the person can press.
 */
import type { ConnectFailure } from '@localix-ai/localixd-sdk'
import { checkInitialize, LOCALIX_PROTOCOL } from '@localix-ai/localixd-sdk'
import type { ConnectionView } from '@localix-code/contracts'

import type { HostEvent } from './api.ts'
import { daemonInfo } from './daemon.ts'
import { fetchDraft } from './draft.ts'
import { dropHandovers } from './handover-answer.ts'
import { describe } from './errors.ts'
import { dropLaunches } from './launch.ts'
import type { CallError } from './link.ts'
import { requestList } from './list.ts'
import { askEverySignIn } from './sign-in.ts'
import { askFavourites } from './favourites.ts'
import { askAccount } from './localix-account.ts'
import { askMachine } from './machine.ts'
import { askPrefs } from './prefs.ts'
import { askProjects, holdFolders } from './projects.ts'
import { osName, systemsWords, systemWords } from './systems.ts'
import { detachAll, resumeAll } from './open.ts'
import type { Tx } from './tx.ts'
import { call, effect, emit, forgetCalls, log, setConn } from './tx.ts'

/** Seconds before each restart; after the last the daemon is left stopped. */
const BACKOFF = [1, 2, 4, 8, 16] as const
const STDERR_TAIL = 2000
/** Why a new chat waiting for its session failed when the daemon went away. */
const STOPPED = 'localixd stopped before the session was made.'

function setConnection(tx: Tx, change: Partial<ConnectionView>): void {
  emit(tx, { op: 'connection', connection: { ...tx.state.view.connection, ...change } })
}

/** The process started: the host connects, and the core waits for `connected` or `refused`. */
export function onSpawned(tx: Tx): void {
  dropLaunches(tx, STOPPED)
  dropHandovers(tx)
  forgetCalls(tx)
  setConn(tx, { greeted: false, restarting: false, alive: true, replacing: false })
  setConnection(tx, { phase: 'starting', problem: null })
}

/** What to offer when the daemon speaks another protocol: the side that is behind updates. */
function mismatchProblem(daemon: string, newer: boolean) {
  return newer
    ? {
        title: `${daemon} needs a newer client`,
        actions: ['update-extension', 'show-extension', 'logs'] as const,
      }
    : {
        title: `${daemon} is older than this client needs`,
        actions: ['install', 'logs'] as const,
      }
}

/** Why an older daemon is offered no install: the latest release is no newer than it. */
const NO_NEWER_RELEASE =
  "No localixd release speaks this client's protocol yet. Update localixd when one is out, or install the matching version by hand."

/**
 * The host found no release newer than the daemon that is too old: the problem keeps its title,
 * says why, and offers the logs alone, since an install would bring the same daemon back. Told
 * with no problem shown (the daemon is ready), it changes nothing.
 */
export function onNewest(tx: Tx): void {
  const { problem } = tx.state.view.connection
  if (problem === null) return
  log(tx, 'info', 'the latest localixd release is no newer than the one that is too old')
  setConnection(tx, {
    problem: { title: problem.title, detail: NO_NEWER_RELEASE, actions: ['logs'] },
  })
}

/** The daemon as a sentence names it: by its version when it said one. */
const named = (version: string | null, start: boolean): string =>
  version === null ? `${start ? 'This' : 'this'} localixd` : `localixd ${version}`

function mismatch(tx: Tx, version: string | null, protocol: number | null): void {
  const said = protocol === null ? 'no protocol number' : `protocol ${protocol}`
  const detail = `This client was built for protocol ${LOCALIX_PROTOCOL} of localixd; ${named(version, false)} speaks ${said}. Update the one that is older.`
  log(tx, 'error', detail)
  const newer = protocol !== null && protocol > LOCALIX_PROTOCOL
  const { title, actions } = mismatchProblem(named(version, true), newer)
  setConnection(tx, {
    phase: 'failed',
    daemon: protocol === null || version === null ? null : { version, protocol },
    problem: { title, detail, actions: [...actions] },
  })
}

/**
 * `connect` was answered: the answer judged by the SDK's `checkInitialize`, the one judgement
 * `connect` made too. A daemon that does not speak the extension (plain ACP) is shown as one that
 * speaks no protocol number: the person updates the one that is older.
 */
export function onConnected(tx: Tx, event: Extract<HostEvent, { kind: 'connected' }>): void {
  const verdict = checkInitialize(event.answer)
  if (!verdict.ok) return onRefused(tx, verdict.failure)
  if (!verdict.extension) {
    return mismatch(tx, verdict.daemon?.version ?? event.answer.info.version, null)
  }
  const info = daemonInfo(verdict.daemon)
  setConn(tx, { greeted: true, attempts: 0 })
  tx.state = { ...tx.state, held: {} }
  setConnection(tx, {
    phase: 'ready',
    daemon: { version: info.version, protocol: info.protocol },
    problem: null,
    harnesses: info.harnesses,
    denied: info.denied,
  })
  log(tx, 'info', `localixd ${info.version} (protocol ${info.protocol}) is ready`)
  requestList(tx)
  askEverySignIn(tx)
  if (!info.denied.includes('usage.read')) {
    call(tx, '_ai.localix/usage/list', {}, { kind: 'usage' })
    call(tx, '_ai.localix/usage/watch', {}, { kind: 'watch' })
  }
  resumeAll(tx)
  fetchDraft(tx)
  askFavourites(tx)
  askPrefs(tx)
  askMachine(tx)
  askAccount(tx)
  askProjects(tx)
  holdFolders(tx)
}

function onGreetFailed(tx: Tx, error: CallError): void {
  const detail = describe(error)
  log(tx, 'error', `initialize was refused: ${detail} [${error.code}]`)
  setConnection(tx, {
    phase: 'failed',
    problem: { title: 'localixd refused this client', detail, actions: ['retry', 'logs'] },
  })
}

type Failures = {
  readonly [K in ConnectFailure['kind']]: (
    tx: Tx,
    failure: Extract<ConnectFailure, { kind: K }>,
  ) => void
}

/** A greeting the SDK could not read, or an ACP version it does not speak: another contract. */
function unreadable(tx: Tx, what: string): void {
  log(tx, 'error', what)
  mismatch(tx, null, null)
}

const FAILURES: Failures = {
  refused: (tx, failure) => {
    const { code, message, data } = failure.error
    onGreetFailed(tx, { code, message, data })
  },
  protocol: (tx, failure) => mismatch(tx, failure.version, failure.daemon),
  version: (tx, failure) =>
    unreadable(tx, `localixd answered ACP version ${failure.answered}; this client speaks 2`),
  meta: (tx, failure) =>
    unreadable(
      tx,
      `${failure.key} on the initialize answer does not fit: ${failure.error.message}`,
    ),
  peer: (tx, failure) => {
    // The process ended before it answered: its `exited` says what happened and restarts it.
    if (!tx.state.conn.alive) return
    unreadable(tx, `localixd gave no answer to initialize: ${failure.error.message}`)
  },
}

/** `connect` gave up on this process. */
export function onRefused(tx: Tx, failure: ConnectFailure): void {
  const handle = FAILURES[failure.kind] as (tx: Tx, failure: ConnectFailure) => void
  handle(tx, failure)
}

export function onMissing(tx: Tx, event: Extract<HostEvent, { kind: 'missing' }>): void {
  setConn(tx, { restarting: false, alive: false, replacing: false })
  effect(tx, { kind: 'timer', at: null })
  // The folders searched go to the log: on screen they are a dozen system paths to someone who
  // never installed localixd, and the chat is shown under more than one product's name.
  if (event.searched.length > 0)
    log(tx, 'info', `localixd not found in: ${event.searched.join(', ')}`)
  setConnection(tx, {
    phase: 'missing',
    problem: {
      title: 'localixd is not installed',
      detail:
        'The chat runs your coding agent through localixd, the Localix daemon. Install it to start.',
      actions: ['install', 'install-terminal', 'retry'],
    },
  })
}

/** Where to read about localixd and the systems it runs on. */
const DAEMON_DOCS = { label: 'About localixd', url: 'https://localixd.localix.ai/' } as const

/**
 * The release has no build of localixd for this system: one calm page that says where it runs,
 * with nothing to retry and no restart, since nothing here would change the answer.
 */
export function onUnsupported(tx: Tx, event: Extract<HostEvent, { kind: 'unsupported' }>): void {
  setConn(tx, { restarting: false, alive: false, replacing: false })
  effect(tx, { kind: 'timer', at: null })
  log(tx, 'info', `localixd has no build for ${event.system}: ${event.systems.join(', ')}`)
  const here = systemWords(event.system)
  const where =
    event.systems.length > 0
      ? `It is published for ${systemsWords(event.systems)}, not yet for ${here}.`
      : `It is not published for ${here} yet.`
  setConnection(tx, {
    phase: 'missing',
    problem: {
      title: `localixd does not run on ${osName(event.system)} yet`,
      detail: `The chat runs your coding agent through localixd, the Localix daemon. ${where}`,
      actions: [],
      link: DAEMON_DOCS,
      settled: true,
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
  forgetCalls(tx)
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
