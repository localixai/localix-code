/**
 * This computer for a page in a browser (TERM-122): the machine of the account whose key answers
 * on this computer's loopback port (localixd `docs/link.md`, "The same stream on this machine"),
 * found by an `IK` knock with each machine's key (the one the relay lists for a computer that admits
 * by the account, the log's for one that admits by the log: `machineHere`); no code, no pairing. A
 * computer away is not knocked on. The port is the default one, or the one the page's address names.
 */
import type { Computer } from '@localix-code/contracts'
import { admitsByLog } from '@localix-code/contracts'
import type { Reach, Scope } from '@localix-code/transport-relay'
import { LOCAL_ADDRESS, machineHere, webCrypto } from '@localix-code/transport-relay'

import { LOCAL_STACK } from './account-config.ts'
import { WEB_ACCOUNT } from './account-place.ts'

/** The daemon's `/v1/local` at `port` on this computer. */
const localAddress = (port: number): string => `ws://127.0.0.1:${String(port)}/v1/local`

/** The loopback port `lab-local` gives the local stack's daemon (`daemon.toml`), separate from
 *  the person's production daemon on 7787. */
const LOCAL_STACK_ADDRESS = localAddress(7797)

/** The address a page tries: the default port (7797 on the local stack, 7787 in production), or
 *  the one its address names (`?localixd=7798`, a daemon that listens on another port). */
export function addressOf(search: string): string {
  const port = Number(new URLSearchParams(search).get('localixd'))
  if (Number.isInteger(port) && port > 0 && port < 65_536) return localAddress(port)
  return WEB_ACCOUNT === LOCAL_STACK ? LOCAL_STACK_ADDRESS : LOCAL_ADDRESS
}

/** What the knock needs of the account: how its relay is reached, and the session's scope. */
export interface HereReach {
  readonly reach: Reach
  readonly scope: Scope
}

/** The device id of the account's machine on this computer, or null when none of them is (or
 *  the log cannot be read now: the list then names none as here). */
export function findHere(
  reach: HereReach,
  address: string,
  computers: readonly Computer[],
): Promise<string | null> {
  const on = computers.filter((computer) => computer.online)
  const listed = Object.fromEntries(
    on.flatMap((computer) =>
      admitsByLog(computer) || computer.noise === null ? [] : [[computer.device, computer.noise]],
    ),
  )
  return machineHere(webCrypto, {
    reach: reach.reach,
    scope: reach.scope,
    address,
    machines: on.map((computer) => computer.device),
    listed,
  }).catch(() => null)
}
