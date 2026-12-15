/**
 * Which machine of the account runs on this computer (localixd `docs/link.md`, "The same stream on
 * this machine", "Opening: IK"): the one whose key opens message 1 on this computer's loopback
 * port. Each machine of the account's log is tried in turn with its own key, as a stream to it
 * would open: a daemon that holds another key closes `4400 key_mismatch` at once; any other end
 * (its message 2, or a refusal of this page's key, which only that key's holder can say) means it
 * is the one. Nothing answering on the port means none is. The socket is closed right after, and
 * a machine found not to be here is remembered as such (`notHere`), so its streams go straight
 * through the relay.
 */
import type { Crypto } from '../crypto/port.ts'
import { IK_HEADER, beginIk, ikPrologue } from '../noise/ik.ts'
import { concat } from '../protocol/bytes.ts'
import { opening } from '../trust/payload.ts'
import { KEY_MISMATCH, notHere, reachLocal } from './local.ts'
import { syncLog } from './log-sync.ts'
import type { Reach } from './relay.ts'
import type { Scope } from './store.ts'
import { deviceKeys } from './store.ts'

/** What the probe opens with: a page's `initialize`, as a stream would carry it. */
const INITIALIZE = JSON.stringify({
  jsonrpc: '2.0',
  id: 0,
  method: 'initialize',
  params: { protocolVersion: 1, clientCapabilities: {} },
})

export interface HereAsk {
  readonly reach: Reach
  readonly scope: Scope
  /** This computer's port: `LOCAL_ADDRESS`, or the one a page was told. */
  readonly address: string
  /** The account's machines, by device id, in the order to try them. */
  readonly machines: readonly string[]
}

/** What one knock on this computer's port says of a machine: nothing answers there, another
 *  machine's daemon does (`4400 key_mismatch`), or this machine's own does. */
export type Knock = 'absent' | 'elsewhere' | 'here'

/** The first of `machines` whose knock says it is here; none once the port does not answer. */
export async function firstHere(
  machines: readonly string[],
  knock: (id: string) => Promise<Knock | null>,
): Promise<string | null> {
  for (const id of machines) {
    const said = await knock(id)
    if (said === 'absent') return null
    if (said === 'here') return id
    if (said === 'elsewhere') notHere(id)
  }
  return null
}

/** The device id of the machine on this computer's port, or null when none of `machines` is. */
export async function machineHere(crypto: Crypto, ask: HereAsk): Promise<string | null> {
  const keys = await deviceKeys(crypto, ask.scope)
  const log = await syncLog(crypto, ask.reach, ask.scope)
  return firstHere(ask.machines, async (id): Promise<Knock | null> => {
    const machine = log.state?.devices.get(id)
    // Not a device of the log as this page holds it: nothing to knock with.
    if (machine === undefined) return null
    const frames = await reachLocal(ask.address)
    if (frames === null) return 'absent'
    const start = {
      local: keys.agreement,
      remote: machine.record.noise,
      ephemeral: await crypto.agreementKey(),
      prologue: ikPrologue(),
    }
    const { first } = await beginIk(crypto, start, opening(log.head, INITIALIZE))
    frames.socket.send(concat(Uint8Array.of(IK_HEADER), first).slice())
    const reply = await frames.next()
    frames.socket.close(1000)
    return reply === null && frames.closed() === KEY_MISMATCH ? 'elsewhere' : 'here'
  })
}
