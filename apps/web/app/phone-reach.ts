/**
 * How the phone app reaches one machine of its list, by its kind (`src/host/phone/machines.ts`),
 * the one owner of the phone's connecting (a list of machines calls `reachOf` and nothing else):
 * a server of this phone by the port and this app's device token the shell gives at each attempt
 * (started first when it stands stopped; neither is ever shown to a person); an account's machine
 * through the relay with the session's token as it is at each attempt (`relayConnect`), once this
 * app joined the account's log (`joined`). Each attempt is a new transport; nothing here keeps a token.
 */
import { connectDaemon, pageNet } from '@localix-code/runtime'

import type { PageAccount } from '../src/host/page-account.ts'
import type { ListedMachine } from '../src/host/phone/machines.ts'
import type { PhoneHost } from '../src/host/phone/servers.ts'
import type { Transport } from '../src/host/platform/port.ts'
import { relayConnect } from '../src/host/relay-host.ts'

/** Where each kind of machine is reached from. */
export interface Reaches {
  readonly servers: PhoneHost
  readonly account: PageAccount | null
}

/** Why a machine of the list cannot be reached, said as the chat says a failed connection. */
class UnreachableError extends Error {}

const origin = (): string => globalThis.location.origin

type Reach = (machine: ListedMachine, reaches: Reaches) => () => Promise<Transport>

/** How each kind is reached: a new connection at each call. */
const KINDS: { readonly [K in ListedMachine['kind']]: Reach } = {
  phone: (machine, reaches) => async () => {
    const { port, token } = await reaches.servers.ready(machine.own)
    return connectDaemon({ port, token }, pageNet, origin())
  },
  account: (machine, reaches) => async () => {
    // A machine talks only to the devices the account's log holds: this one, once it joined.
    const opened = await reaches.account?.gate.joined
    if (opened === undefined || reaches.account === null)
      throw new UnreachableError('This app has no Localix Account.')
    const { session } = opened
    return relayConnect({
      relay: reaches.account.config.relay,
      scope: session.scope,
      machine: machine.own,
      token: () => session.token(),
      local: null,
    })()
  },
}

/** A new connection to `machine` at each call, by its kind. */
export const reachOf = (machine: ListedMachine, reaches: Reaches): (() => Promise<Transport>) =>
  KINDS[machine.kind](machine, reaches)
