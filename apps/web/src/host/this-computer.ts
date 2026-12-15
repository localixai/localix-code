/**
 * This computer for a page in a browser (TERM-122): the machine of the account whose key answers
 * on this computer's loopback port (localixd `docs/link.md`, "The same stream on this machine"),
 * found by an `IK` knock with each machine's key from the account's log (`machineHere`); no code,
 * no pairing. The port is the default one, or the one the page's address names.
 */
import type { Scope } from '@localix-code/transport-relay'
import { LOCAL_ADDRESS, machineHere, webCrypto } from '@localix-code/transport-relay'

import type { AccountMachine } from './account-machines.ts'

/** The daemon's `/v1/local` at `port` on this computer. */
const localAddress = (port: number): string => `ws://127.0.0.1:${String(port)}/v1/local`

/** The address a page tries: the default port, or the one its address names (`?localixd=7798`,
 *  a daemon of this computer that listens on another port). */
export function addressOf(search: string): string {
  const port = Number(new URLSearchParams(search).get('localixd'))
  return Number.isInteger(port) && port > 0 && port < 65_536 ? localAddress(port) : LOCAL_ADDRESS
}

/** What the knock needs of the account: where its relay is, the session's token and scope. */
export interface HereReach {
  readonly relay: string
  readonly token: string
  readonly scope: Scope
}

/** The device id of the account's machine on this computer, or null when none of them is (or
 *  the log cannot be read now: the list then names none as here). */
export const findHere = (
  reach: HereReach,
  address: string,
  machines: readonly AccountMachine[],
): Promise<string | null> =>
  machineHere(webCrypto, {
    reach: { relay: reach.relay, token: reach.token },
    scope: reach.scope,
    address,
    machines: machines.map((machine) => machine.device),
  }).catch(() => null)
