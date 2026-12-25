/**
 * The core's `spawn` and `kill` for a host that reaches a localixd already running (through the
 * relay, or the app's own by its shell): the daemon is not the host's child but one that is already running, so to
 * start it is to connect, and to stop it is to close that connection. The core
 * hears the same events as from a process: `spawned` once a socket is open, then the SDK's
 * `connected` or `refused`, and `exited` once the socket ended and the SDK delivered all before
 * it. A connection that could not be made is an `exited` with the reason as its last words, so the
 * core shows it and tries again on its own schedule. A clean close after a greeting reads as a
 * handover (code 0), which the core answers by connecting again at once. A connection through
 * the relay (a machine reached from a page) says why it ended, and the core's `exited` carries it
 * (`ended`): the same port, one transport each attempt, a new ticket and handshake each time.
 */
import type { EndKind } from '@localix-code/contracts'
import { END_KINDS } from '@localix-code/contracts'
import type { HostEvent } from '@localix-code/core'
import { watched } from '../link.ts'
import { describeError } from '../log.ts'
import type { Transport } from '@localix-ai/localixd-sdk'
import type { SocketEnd } from './socket.ts'

export interface DaemonDeps {
  readonly feed: (event: HostEvent) => void
  /** Makes a new connection to the daemon, or rejects with words for the person. */
  readonly connect: () => Promise<Transport>
  /** Makes ready what the next connection starts from, without making it; none, nothing is. */
  readonly prepare?: () => Promise<void>
  /** The SDK's connection over it (`DaemonLink.open`); settles once it hands nothing more on. */
  readonly open: (transport: Transport) => Promise<void>
  /** A random draw in [0, 1) for a remote end's wait (`Math.random` when left out). */
  readonly chance?: () => number
  /** Called right after `exited` has been fed to the core for the active attempt. */
  readonly onExited?: (reason: unknown) => void
}

/** The core's daemon port: `start` connects, `stop` closes, `dispose` silences teardown. */
export interface DaemonPort {
  start(): Promise<void>
  stop(): Promise<void>
  /** Makes ready for a new connection beside the one that stands, and says `prepared`. */
  prepare?(): void
  dispose(): Promise<void>
}

const isEnd = (value: unknown): value is SocketEnd =>
  typeof value === 'object' && value !== null && 'clean' in value && 'words' in value

const KINDS: ReadonlySet<unknown> = new Set(END_KINDS)

/** A connection through the relay's end (`transport-relay`'s `RelayEnd`): its kind decides. */
interface KindedEnd {
  readonly kind: EndKind
  readonly detail: string
  readonly retryAfter: number | null
}

const isKinded = (value: unknown): value is KindedEnd =>
  typeof value === 'object' &&
  value !== null &&
  'kind' in value &&
  KINDS.has(value.kind) &&
  'detail' in value &&
  typeof value.detail === 'string'

/** The core's `exited` for a socket's end: clean as code 0, else 1 with its words; a relay's
 *  end also says why, with the host's random draw for its wait. */
function exitOf(reason: unknown, chance: () => number): HostEvent {
  if (isKinded(reason)) {
    const ended = { kind: reason.kind, retryAfter: reason.retryAfter ?? null, chance: chance() }
    return { kind: 'exited', code: 1, signal: null, stderr: reason.detail, ended }
  }
  const end = isEnd(reason) ? reason : null
  return {
    kind: 'exited',
    code: end?.clean === true ? 0 : 1,
    signal: null,
    stderr: end === null || end.clean ? '' : end.words,
  }
}

export function daemonPort(deps: DaemonDeps): DaemonPort {
  // The newest connection's number: what an older one says as it ends is not the core's concern.
  let newest = 0
  let current: Transport | null = null
  /** The number of the connection being made, while it is. */
  let making: number | null = null
  return {
    async start() {
      const mine = ++newest
      current?.close()
      current = null
      let transport: Transport
      making = mine
      try {
        transport = await deps.connect()
      } catch (error) {
        if (making === mine) making = null
        if (mine === newest) {
          deps.feed({ kind: 'exited', code: 1, signal: null, stderr: describeError(error) })
          deps.onExited?.(error)
        }
        return
      }
      if (making === mine) making = null
      if (mine !== newest) return transport.close()
      deps.feed({ kind: 'spawned' })
      const opened: { done: Promise<void> } = { done: Promise.resolve() }
      const ended = (reason: unknown): void => {
        if (mine !== newest) return
        current = null
        // Read a turn later: a socket that ended before `start` ends inside `open` itself.
        void Promise.resolve()
          .then(() => opened.done)
          .catch(() => undefined)
          .then(() => {
            if (mine !== newest) return
            deps.feed(exitOf(reason, deps.chance ?? Math.random))
            deps.onExited?.(reason)
          })
      }
      current = watched(transport, ended)
      opened.done = deps.open(current)
    },
    async stop() {
      if (current !== null) current.close()
      // One that ended already is only delivering what came before: its end is still to be told.
      else if (making !== null) newest += 1
    },
    prepare() {
      const at = newest
      // Not made ready, the connection is made as it always is: the doubt's own moment decides.
      deps.prepare?.().then(
        () => {
          if (at === newest) deps.feed({ kind: 'prepared' })
        },
        () => undefined,
      )
    },
    async dispose() {
      newest += 1
      const active = current
      current = null
      active?.close()
    },
  }
}
