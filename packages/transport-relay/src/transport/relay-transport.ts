/**
 * The SDK's transport to a machine through the relay (`@localix-ai/localixd-sdk`, `Transport`;
 * TERM-118 E5.1). The SDK's first message is its `initialize`: it is held and sent inside the
 * `IK` handshake, so it goes once, and the machine's first sealed frame is its answer. Every later
 * message is one sealed frame, sent in order; what arrives is handed over in order; the end is
 * the connection machine's (`core/connection.ts`), said once. A transport is one attempt: a
 * reconnection is a new transport, with a new ticket and a new handshake.
 */
import type { Transport, TransportListener } from '@localix-ai/localixd-sdk'

import { BrowserConnection } from '../browser/connection.ts'
import type { Target } from '../browser/target.ts'
import type { Crypto } from '../crypto/port.ts'

export function relayTransport(crypto: Crypto, target: Target): Transport {
  let listener: TransportListener | null = null
  let connection: BrowserConnection | null = null
  let closed = false
  return {
    start: (given) => {
      listener = given
      if (closed) given.end({ kind: 'closed', detail: 'closed before start', retryAfter: null })
    },
    send: (text) => {
      if (closed) return
      if (connection) return connection.send(text)
      connection = new BrowserConnection(crypto, target, {
        message: (arrived) => listener?.message(arrived),
        end: (reason) => listener?.end(reason),
      })
      connection.start(1, text)
    },
    close: () => {
      if (closed) return
      closed = true
      if (connection) return connection.close()
      // No connection was made to end its streams with it: what waits on them would wait for ever.
      target.streams?.drop()
      listener?.end({ kind: 'closed', detail: 'closed before send', retryAfter: null })
    },
  }
}
