/**
 * The connections a test page keeps open through the relay, one per machine it reaches (the
 * rig's first by default, another by `to`): how each ended, whether a request on it still
 * answers, the `work/changed` it was sent, and a request of the daemon's extension on it.
 */
import { connect } from '@localix-ai/localixd-sdk'
import type { Transport } from '@localix-ai/localixd-sdk'

import { syncLog } from '../../src/browser/log-sync.ts'
import { webCrypto } from '../../src/browser/webcrypto.ts'
import { base64url } from '../../src/protocol/bytes.ts'
import { relayTransport } from '../../src/transport/relay-transport.ts'
import type { Rig } from './rig-scope.ts'
import { rigScope } from './rig-scope.ts'

/** The rig, which of its machines a call is for (its first when none), and the Noise key the
 *  relay's list gives for it where the machine admits by the account. */
type Aimed = Rig & { readonly to?: string; readonly listed?: string }

interface Held {
  connection: Awaited<ReturnType<typeof connect>> | null
  ended: string | null
  changes: unknown[]
}

const held = new Map<string, Held>()
/** The rig's first machine: a call that names none is for it. */
let first = ''

const one = (to?: string): Held | undefined => held.get(to ?? first)

/** Opens an SDK connection to a machine and keeps it; its end lands on its `ended`. */
export async function relayOpen(rig: Aimed): Promise<boolean> {
  const machine = rig.to ?? rig.machine
  const kept: Held = { connection: null, ended: null, changes: [] }
  held.set(machine, kept)
  first = rig.machine
  const target = {
    reach: { relay: rig.relay, token: rig.token },
    scope: rigScope(rig),
    machine,
    local: null,
    ...(rig.listed === undefined ? {} : { byAccount: { noise: rig.listed } }),
  }
  // The transport's own end is kept as it says it: a connection refused before `initialize` is
  // answered tells the SDK only that the peer closed.
  const inner = relayTransport(webCrypto, target)
  const transport: Transport = {
    ...inner,
    start: (listener) =>
      inner.start({
        ...listener,
        end: (reason) => {
          kept.ended = JSON.stringify(reason)
          listener.end(reason)
        },
      }),
  }
  kept.connection = await connect({
    transport,
    client: { name: 'localix-web-test', version: '0.0.0' },
    handlers: {
      'session/request_permission': () => Promise.resolve({ outcome: { outcome: 'cancelled' } }),
    },
    notifications: {
      '_ai.localix/work/changed': (note) => {
        kept.changes.push(note)
      },
    },
  })
  return true
}

/** How a kept connection ended (null while open), and whether a request on it still answers. */
export async function relayHeld(to?: string): Promise<{ ended: string | null; answers: boolean }> {
  const kept = one(to)
  const answers = kept?.connection
    ? await kept.connection.acp.request('session/list', {}).then(
        () => true,
        () => false,
      )
    : false
  return { ended: kept?.ended ?? null, answers }
}

/** The Noise key (base64url) the page's checked log holds for the rig's machine; null for none. */
export async function relayLogKey(rig: Rig): Promise<string | null> {
  const log = await syncLog(webCrypto, { relay: rig.relay, token: rig.token }, rigScope(rig))
  const machine = log.state?.devices.get(rig.machine)
  return machine ? base64url(machine.record.noise) : null
}

/** Closes a kept connection as a page leaving it does; it stays listed with its end. */
export function relayClose(to?: string): void {
  one(to)?.connection?.close()
}

/** A connection that is refused: how its transport ended. */
export async function relayRefused(rig: Aimed): Promise<string> {
  return relayOpen(rig).then(
    () => 'connected',
    (error: unknown) => one(rig.to ?? rig.machine)?.ended ?? String(error),
  )
}

/** One of the daemon's extension's requests on a kept connection: its result, or its error. */
export async function relayAsk(method: string, params: unknown, to?: string): Promise<unknown> {
  const localix = one(to)?.connection?.localix as
    | { request: (method: string, params: unknown) => Promise<unknown> }
    | undefined
  if (!localix) return { error: 'no connection' }
  return localix.request(method, params).then(
    (result) => ({ result }),
    (error: unknown) => {
      if (!(error instanceof Error)) return { error: String(error) }
      const { code, data } = error as Error & { code?: unknown; data?: unknown }
      return { error: { message: error.message, code, data } }
    },
  )
}

/** The `work/changed` notifications a kept connection was sent. */
export const relayChanges = (to?: string): unknown[] => one(to)?.changes ?? []
