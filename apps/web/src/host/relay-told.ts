/**
 * The account told while a connection to one of its machines is open: from its first message to its
 * end, and how it ended (refused for its token, let go by the page). The host hears of the end after
 * the core did.
 */
import type { Transport } from './platform/port.ts'

const AUTH_END: Readonly<Record<string, boolean>> = { authentication: true }

/** Post-exit callbacks run deterministically right after `daemonPort` feeds `exited` to core. */
const afterExit = new WeakMap<Transport, (reason: unknown, disposed?: boolean) => void>()

/** Tells a transport made by `told` that it ended, for `reason`, or was let go (`disposed`). */
export const endTold = (transport: Transport, reason: unknown, disposed = false): void =>
  afterExit.get(transport)?.(reason, disposed)

const isAuthEnd = (reason: unknown): boolean => {
  if (typeof reason !== 'object' || reason === null || !('kind' in reason)) return false
  const value = (reason as { readonly kind: unknown }).kind
  return typeof value === 'string' && AUTH_END[value] === true
}

/** `transport`, the account told while it is open: from its first message to its end, and the
 *  host told of the end once `daemonPort` has delivered `exited` to the core. */
export function told(
  transport: Transport,
  opened: () => (how?: 'auth' | 'quiet') => void,
  ended: () => void,
): Transport {
  let release: ((how?: 'auth' | 'quiet') => void) | null = null
  let used = false
  let settled = false
  const finish = (reason: unknown, disposed = false): void => {
    if (settled) return
    settled = true
    const how = disposed ? 'quiet' : isAuthEnd(reason) ? 'auth' : undefined
    // Refused for its token before a word was sent (the ticket asked with a token the relay no
    // longer takes): the account is still told, so it asks for a fresh token, and the connection
    // that waits for one is made again; else it would wait for a token nobody asks for.
    if (release === null && how === 'auth') release = opened()
    release?.(how)
    release = null
    if (!disposed) ended()
  }
  const wrapped: Transport = {
    start: (listener) => transport.start(listener),
    send: (text) => {
      if (!used) {
        used = true
        release = opened()
      }
      transport.send(text)
    },
    close: () => transport.close(),
  }
  afterExit.set(wrapped, finish)
  return wrapped
}
