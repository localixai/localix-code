/**
 * The daemon's process and the greeting: the host connects when it starts (the SDK's `connect`
 * sends `initialize` and checks the protocol), then the list, usage and every open session
 * resumed. What follows its end is `ended.ts`'s.
 */
import type { ConnectFailure } from '@localix-ai/localixd-sdk'
import { checkInitialize, LOCALIX_PROTOCOL } from '@localix-ai/localixd-sdk'
import type { ConnectionView, OutdatedView } from '@localix-code/contracts'

import type { HostEvent } from './api.ts'
import { daemonInfo, outdatedView } from './daemon.ts'
import { fetchDraft } from './draft.ts'
import { dropHandovers } from './handover-answer.ts'
import { describe } from './errors.ts'
import { dropLaunches } from './launch.ts'
import type { CallError } from './link.ts'
import { requestList } from './list.ts'
import { askAgentsAnew } from './agent-word.ts'
import { askFavourites } from './favourites.ts'
import { askAccount } from './localix-account.ts'
import { askMachine } from './machine.ts'
import { askSystem } from './devices.ts'
import { askPrefs } from './prefs.ts'
import { askProjects, holdFolders } from './projects.ts'
import { tasksConnected, tasksLost } from './tasks/index.ts'
import { terminalsConnected } from './person-terminals.ts'
import { metaOf } from './wire.ts'
import { osName, systemsWords, systemWords } from './systems.ts'
import { resumeAll } from './open.ts'
import type { Tx } from './tx.ts'
import { call, effect, emit, forgetCalls, log, setConn } from './tx.ts'

/** A peer's failures that mean its connection ended: what follows is its `exited`'s. */
const ENDED_BEFORE_ANSWER: ReadonlySet<string> = new Set(['closed'])

/** Why a new chat waiting for its session failed when the daemon went away. */
export const STOPPED = 'localixd stopped before the session was made.'

export function setConnection(tx: Tx, change: Partial<ConnectionView>): void {
  emit(tx, { op: 'connection', connection: { ...tx.state.view.connection, ...change } })
}

/** The connection as a greeting leaves it: `change`, and the older `serve` it told of, if any
 *  (what an earlier greeting told of goes). */
function setGreeted(tx: Tx, change: Partial<ConnectionView>, outdated: OutdatedView | null): void {
  const { outdated: _earlier, ...connection } = tx.state.view.connection
  const told = outdated === null ? {} : { outdated }
  emit(tx, { op: 'connection', connection: { ...connection, ...change, ...told } })
}

/** The process started: the host connects, and the core waits for `connected` or `refused`. */
export function onSpawned(tx: Tx): void {
  dropLaunches(tx, STOPPED)
  dropHandovers(tx)
  forgetCalls(tx)
  tasksLost(tx)
  setConn(tx, {
    greeted: false,
    restarting: false,
    alive: true,
    replacing: false,
    spawnedAt: tx.now,
    exhausted: false,
    doubted: null,
  })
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
 * says why (in the host's own words where it gives them), and offers the logs alone, since an
 * install would bring the same daemon back. Told with no problem shown (the daemon is ready), it
 * changes nothing.
 */
export function onNewest(tx: Tx, said: string = NO_NEWER_RELEASE): void {
  const { problem } = tx.state.view.connection
  if (problem === null) return
  log(tx, 'info', 'the latest localixd release is no newer than the one that is too old')
  setConnection(tx, {
    problem: { title: problem.title, detail: said, actions: ['logs'] },
  })
}

/** The daemon as a sentence names it: by its version when it said one. */
const named = (version: string | null, start: boolean): string =>
  version === null ? `${start ? 'This' : 'this'} localixd` : `localixd ${version}`

function mismatch(tx: Tx, version: string | null, protocol: number | null): void {
  const said = protocol === null ? 'no protocol number' : `protocol ${protocol}`
  const detail = `This client was built for protocol ${LOCALIX_PROTOCOL} of localixd; ${named(version, false)} speaks ${said}. Update the one that is older.`
  log(tx, 'error', detail)
  if (tx.state.conn.doubted !== null) effect(tx, { kind: 'timer', at: null })
  setConn(tx, { doubted: null, exhausted: false })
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
  if (tx.state.conn.doubted !== null) effect(tx, { kind: 'timer', at: null })
  setConn(tx, {
    greeted: true,
    doubted: null,
    exhausted: false,
    attempts: 0,
    greetedAt: tx.now,
    climbed: tx.state.conn.attempts,
  })
  tx.state = { ...tx.state, held: {} }
  const outdated = outdatedView(metaOf('InitializeResponse', event.answer, 'ai.localix/outdated'))
  const change = {
    phase: 'ready',
    daemon: { version: info.version, protocol: info.protocol },
    problem: null,
    harnesses: info.harnesses,
    denied: info.denied,
    asked: info.asked,
    ...(info.noRole === true ? { noRole: true as const } : {}),
    ...(info.device === null ? {} : { device: info.device }),
  } as const
  setGreeted(tx, change, outdated)
  log(tx, 'info', `localixd ${info.version} (protocol ${info.protocol}) is ready`)
  requestList(tx)
  // Asked anew each time: a daemon that restarted has started no agent and told no ways.
  askAgentsAnew(tx)
  if (!info.denied.includes('usage.read')) {
    call(tx, '_ai.localix/usage/list', {}, { kind: 'usage' })
    call(tx, '_ai.localix/usage/watch', {}, { kind: 'watch' })
  }
  resumeAll(tx)
  fetchDraft(tx)
  askFavourites(tx)
  askPrefs(tx)
  askMachine(tx)
  askSystem(tx)
  askAccount(tx)
  askProjects(tx)
  holdFolders(tx)
  tasksConnected(tx)
  terminalsConnected(tx)
}

function onGreetFailed(tx: Tx, error: CallError): void {
  const detail = describe(error)
  log(tx, 'error', `initialize was refused: ${detail} [${error.code}]`)
  if (tx.state.conn.doubted !== null) effect(tx, { kind: 'timer', at: null })
  setConn(tx, { doubted: null, exhausted: false })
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
    // The process or the connection ended before it answered: its `exited` follows, says what
    // happened and decides what comes next. Only a daemon that stays and does not answer is one
    // that cannot be read.
    if (!tx.state.conn.alive || ENDED_BEFORE_ANSWER.has(failure.error.failure.kind)) return
    unreadable(tx, `localixd gave no answer to initialize: ${failure.error.message}`)
  },
}

/** `connect` gave up on this process. */
export function onRefused(tx: Tx, failure: ConnectFailure): void {
  const handle = FAILURES[failure.kind] as (tx: Tx, failure: ConnectFailure) => void
  handle(tx, failure)
}

export function onMissing(tx: Tx, event: Extract<HostEvent, { kind: 'missing' }>): void {
  setConn(tx, {
    restarting: false,
    alive: false,
    replacing: false,
    doubted: null,
    exhausted: false,
  })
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
  setConn(tx, {
    restarting: false,
    alive: false,
    replacing: false,
    doubted: null,
    exhausted: false,
  })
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
