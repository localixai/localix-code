/**
 * The core's `spawn` and `kill` on a phone: localixd is not this app's child but a daemon that is
 * already running (for now, one the person started in a Linux system on the phone), so to start
 * it is to connect to its loopback port, and to stop it is to close that connection. The core
 * hears the same events as from a process: `spawned` once a socket is open, then the SDK's
 * `connected` or `refused`, and `exited` once the socket ended and the SDK delivered all before
 * it. A connection that could not be made is an `exited` with the reason as its last words, so the
 * core shows it and tries again on its own schedule. A clean close after a greeting reads as a
 * handover (code 0), which the core answers by connecting again at once.
 */
import type { HostEvent } from '@localix-code/core'
import { describeError, watched } from '@localix-code/runtime'
import type { Transport } from '@localix-ai/localixd-sdk'

import type { SocketEnd } from './socket.ts'

export interface DaemonDeps {
  readonly feed: (event: HostEvent) => void
  /** Makes a new connection to the daemon, or rejects with words for the person. */
  readonly connect: () => Promise<Transport>
  /** The SDK's connection over it (`DaemonLink.open`); settles once it hands nothing more on. */
  readonly open: (transport: Transport) => Promise<void>
}

/** The core's daemon port: `start` connects, `stop` closes. */
export interface DaemonPort {
  start(): Promise<void>
  stop(): Promise<void>
}

const isEnd = (value: unknown): value is SocketEnd =>
  typeof value === 'object' && value !== null && 'clean' in value && 'words' in value

/** The core's `exited` for a socket's end: clean as code 0, else 1 with its words. */
function exitOf(reason: unknown): HostEvent {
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
  return {
    async start() {
      const mine = ++newest
      current?.close()
      current = null
      let transport: Transport
      try {
        transport = await deps.connect()
      } catch (error) {
        if (mine === newest)
          deps.feed({ kind: 'exited', code: 1, signal: null, stderr: describeError(error) })
        return
      }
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
          .then(() => deps.feed(exitOf(reason)))
      }
      current = watched(transport, ended)
      opened.done = deps.open(current)
    },
    async stop() {
      current?.close()
    },
  }
}
