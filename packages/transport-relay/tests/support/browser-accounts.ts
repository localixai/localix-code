/**
 * A test page signing in to another account while its stream to the rig's machine is open
 * (TERM-118 E5.3): the device machine (`browser/device.ts`) owns which account is current, and
 * every stream of the account given up ends by its word, as an ordinary close. What the page
 * keeps of each account is its own: keys, log and store are by scope, never carried over.
 */
import { connect } from '@localix-ai/localixd-sdk'
import type { Transport } from '@localix-ai/localixd-sdk'

import { BrowserDevice } from '../../src/browser/device.ts'
import type { Account } from '../../src/browser/device.ts'
import { deviceKeys } from '../../src/browser/store.ts'
import { webCrypto } from '../../src/browser/webcrypto.ts'
import type { Device } from '../../src/core/device.ts'
import { hex } from '../../src/protocol/bytes.ts'
import { relayTransport } from '../../src/transport/relay-transport.ts'
import type { Rig } from './rig-scope.ts'
import { rigScope } from './rig-scope.ts'

/** The rig, another account's id and a page token for it. */
type Switching = Rig & { readonly other: string; readonly otherToken: string }

const SETTLED: ReadonlySet<string> = new Set(['loading', 'verifying', 'enrolling'])

/** A device machine whose changes can be waited on. */
function watched(stop: (generation: number) => void) {
  const stages: string[] = []
  const waiting = new Set<() => void>()
  const device = new BrowserDevice(webCrypto, {
    show: () => undefined,
    stopStreams: stop,
    changed: (now: Device) => {
      stages.push(`${now.generation}:${now.stage}`)
      for (const wake of waiting) wake()
    },
  })
  const settled = (generation: number) =>
    new Promise<Device>((done) => {
      const look = () => {
        const now = device.device
        if (now.generation === generation && !SETTLED.has(now.stage)) {
          waiting.delete(look)
          done(now)
        }
      }
      waiting.add(look)
      look()
    })
  return { device, stages, settled }
}

/** The page's signing key in an account, in hex. */
const keysOf = async (account: Account) =>
  hex((await deviceKeys(webCrypto, account.scope)).signing.public)

/** Signs in to the rig's account, opens a stream, signs in to another, then back. */
export async function relaySwitch(rig: Switching): Promise<Record<string, unknown>> {
  const streams = new Map<number, { close: () => void }>()
  const { device, stages, settled } = watched((generation) => {
    streams.get(generation)?.close()
    streams.delete(generation)
  })
  const first: Account = {
    reach: { relay: rig.relay, token: rig.token },
    scope: rigScope(rig),
    name: 'Test browser',
  }
  const other: Account = {
    reach: { relay: rig.relay, token: rig.otherToken },
    scope: rigScope({ ...rig, account: rig.other }),
    name: 'Test browser',
  }
  device.signIn(first)
  const inFirst = await settled(1)

  let ended: unknown = null
  const inner = relayTransport(webCrypto, {
    reach: first.reach,
    scope: first.scope,
    machine: rig.machine,
    local: null,
  })
  const transport: Transport = {
    ...inner,
    start: (listener) =>
      inner.start({
        ...listener,
        end: (reason) => {
          ended = reason
          listener.end(reason)
        },
      }),
  }
  const connection = await connect({
    transport,
    client: { name: 'localix-web-test', version: '0.0.0' },
    handlers: {
      'session/request_permission': () => Promise.resolve({ outcome: { outcome: 'cancelled' } }),
    },
  })
  streams.set(1, connection)
  const answered = await connection.acp.request('session/list', {}).then(
    () => true,
    () => false,
  )

  device.signIn(other)
  const inOther = await settled(2)
  await connection.ended
  const afterSwitch = await connection.acp.request('session/list', {}).then(
    () => true,
    () => false,
  )

  device.signIn(first)
  const back = await settled(3)
  return {
    inFirst: inFirst.stage,
    answered,
    inOther: inOther.stage,
    ended,
    afterSwitch,
    sameKeys: (await keysOf(first)) === (await keysOf(other)),
    back: back.stage,
    stages,
  }
}
