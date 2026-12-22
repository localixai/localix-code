/**
 * The daemon itself, for the localixd screen: what it says of itself, asked once it is ready
 * (`_ai.localix/daemon/info`); a restart the person asks (`daemon/restart`: it answers, then
 * runs again, and every client links again, so the facts are asked anew); and its own log, its
 * last lines read and new ones followed while the screen asks for them (`daemon/logs`,
 * `daemon/logs/follow`, `daemon/log`), at most `LOG_LINES_KEPT`, the newest last.
 */
import type { CoreIntent, LogLineView, LogView, MachineView } from '@localix-code/contracts'
import { LOG_LINES_KEPT, NO_LOG } from '@localix-code/contracts'

import { refused } from './errors.ts'
import type { CallError } from './link.ts'
import type { Tx } from './tx.ts'
import { call, emit, log as note } from './tx.ts'
import type { Obj } from './wire.ts'
import { bool, child, list, num, obj, str } from './wire.ts'

/** How many of the last lines the screen is shown as it opens. */
const FIRST_LINES = 200

/** What the daemon said of itself, as the screen shows it; null for an answer that is not one. */
function machineOf(payload: unknown): MachineView | null {
  const info = obj(payload)
  const daemon = child(info, 'daemon')
  const version = str(daemon, 'version')
  if (version === null) return null
  const store = child(info, 'store')
  const link = child(info, 'link')
  const program = child(info, 'program')
  return {
    version,
    startedAt: str(daemon, 'startedAt') ?? '',
    protocol: num(info, 'protocol') ?? 0,
    pid: num(info, 'pid') ?? 0,
    folder: str(info, 'folder') ?? '',
    logFile: str(info, 'logFile'),
    socket: str(info, 'socket'),
    tcp: str(info, 'tcp'),
    store: { format: num(store, 'format') ?? 0, bytes: num(store, 'bytes') ?? 0 },
    link: link ? { state: str(link, 'state') ?? 'off', url: str(link, 'url') } : null,
    program: { path: str(program, 'path') ?? '', place: str(program, 'place') ?? '' },
    restartable: bool(info, 'restartable') === true,
  }
}

/** One entry of the daemon's log; null for one that is neither a line nor text. */
function lineOf(at: Obj): LogLineView | null {
  if (str(at, 'kind') === 'text') {
    const raw = str(at, 'text')
    return raw === null ? null : { at: null, level: null, event: raw, fields: {} }
  }
  const event = str(at, 'event')
  if (event === null) return null
  const given = child(at, 'fields') ?? {}
  const fields = Object.fromEntries(
    Object.entries(given).flatMap(([key, value]) =>
      typeof value === 'string' ? [[key, value] as const] : [],
    ),
  )
  return { at: str(at, 'at'), level: str(at, 'level'), event, fields }
}

function linesOf(payload: unknown): readonly LogLineView[] {
  return list(obj(payload), 'entries').flatMap((entry) => lineOf(entry) ?? [])
}

function showLog(tx: Tx, log: LogView): void {
  emit(tx, { op: 'log', log })
}

/** The newest `LOG_LINES_KEPT` of `lines`. */
const kept = (lines: readonly LogLineView[]): readonly LogLineView[] =>
  lines.length > LOG_LINES_KEPT ? lines.slice(lines.length - LOG_LINES_KEPT) : lines

export function askMachine(tx: Tx): void {
  call(tx, '_ai.localix/daemon/info', {}, { kind: 'machine' })
  // A screen that followed the log before the link went follows it again, from its start: the
  // last lines are read anew, with those shown before among them.
  if (tx.state.view.log.following) follow(tx)
}

export function onMachine(tx: Tx, payload: unknown): void {
  emit(tx, { op: 'machine', machine: machineOf(payload) })
}

/** The daemon's code for what this device's role does not let it do. */
const NOT_ALLOWED = -32003

/**
 * The machine's own facts are for a device that manages it. One with another role is refused at
 * every connection, as it should be: that is logged, never told to the person as a failure.
 */
export function onMachineFailed(tx: Tx, error: CallError): void {
  if (error.code === NOT_ALLOWED)
    return note(tx, 'info', 'localixd keeps its own facts for a device that manages it')
  refused(tx, 'localixd did not say what it is', null, error)
}

/** The log read from its last lines and followed; what was shown of it before goes. */
function follow(tx: Tx): void {
  showLog(tx, { ...NO_LOG, following: true })
  call(tx, '_ai.localix/daemon/logs', { lines: FIRST_LINES }, { kind: 'logs' })
  call(tx, '_ai.localix/daemon/logs/follow', { on: true }, { kind: 'follow' })
}

export function onLogIntent(
  tx: Tx,
  intent: Extract<CoreIntent, { readonly type: 'daemon.log' }>,
): void {
  if (intent.on === tx.state.view.log.following) return
  if (intent.on) return follow(tx)
  showLog(tx, NO_LOG)
  call(tx, '_ai.localix/daemon/logs/follow', { on: false }, { kind: 'follow' })
}

/** The last lines, read as the screen opened: put before any that came since. */
export function onLogs(tx: Tx, payload: unknown): void {
  const log = tx.state.view.log
  if (!log.following) return
  showLog(tx, { ...log, lines: kept([...linesOf(payload), ...log.lines]) })
}

/** New lines the daemon wrote, and how many it could not send. */
export function onLogged(tx: Tx, payload: unknown): void {
  const log = tx.state.view.log
  if (!log.following) return
  const missed = log.missed + (num(obj(payload), 'missed') ?? 0)
  showLog(tx, { following: true, lines: kept([...log.lines, ...linesOf(payload)]), missed })
}

export function onLogFailed(tx: Tx, error: CallError): void {
  showLog(tx, NO_LOG)
  refused(tx, 'The log of localixd could not be read', null, error)
}

export function onRestartIntent(tx: Tx): void {
  call(tx, '_ai.localix/daemon/restart', {}, { kind: 'restart' })
}

export function onRestartFailed(tx: Tx, error: CallError): void {
  refused(tx, 'localixd could not restart', null, error)
}
