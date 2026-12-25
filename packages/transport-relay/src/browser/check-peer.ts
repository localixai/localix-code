/**
 * The machine's answer held to the account's log, read again after the handshake (localixd
 * `docs/link.md`, "Opening: IK"): the page and the machine both still in it with the keys the
 * handshake used, and the machine's head not another history at a place both hold (a conflict,
 * kept). A removal that came while the answer was on its way stops the attempt here, before
 * anything is delivered.
 */
import type { FailureKind } from '../core/failure.ts'
import type { Crypto } from '../crypto/port.ts'
import type { Head, Log } from '../trust/log.ts'
import { holdsKeys } from '../trust/state.ts'
import { failureOf } from './failures.ts'
import { syncLog } from './log-sync.ts'
import type { Reach } from './relay.ts'
import type { DeviceKeys, Scope } from './store.ts'
import { markConflict } from './store.ts'

/** Whose answer is checked: the account's device, the machine, and how it admits. */
interface Peer {
  readonly reach: Reach
  readonly scope: Scope
  readonly machine: string
  readonly byAccount?: { readonly noise: string }
}

/** What the handshake was made with. */
interface Used {
  readonly keys?: DeviceKeys
  readonly log?: Log
  readonly machineHead?: Head
}

interface Failure {
  readonly kind: FailureKind
  readonly detail: string
}

const refused = (detail: string): Failure => ({ kind: 'trust', detail })

/** Why the machine's answer is not taken; null when it is. */
export async function peerFailure(
  crypto: Crypto,
  { reach, scope, machine, byAccount }: Peer,
  { keys, log, machineHead }: Used,
): Promise<Failure | null> {
  if (!keys || !machineHead) return { kind: 'protocol', detail: 'no answer held' }
  // By the account no log vouches for either end: the relay admitted both tokens of the
  // account, and the handshake sealed the stream to the key it listed.
  if (byAccount) return null
  try {
    const ours = await syncLog(crypto, reach, scope)
    if (ours.standing(machineHead) === 'split') {
      await markConflict(scope, 'split')
      return refused('split')
    }
    const { state } = ours
    if (!state || !holdsKeys(state, keys.signing.public, keys.agreement.public))
      return refused('this page is no longer in the log')
    const now = state.devices.get(machine)
    const used = log?.state?.devices.get(machine)
    if (!now || !used || !holdsKeys(state, now.record.sign, used.record.noise))
      return refused('the machine is no longer in the log')
    return null
  } catch (error) {
    return failureOf(error)
  }
}
