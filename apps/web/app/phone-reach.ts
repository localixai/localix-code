/**
 * How the phone app reaches one machine of its list, by its kind (`src/host/phone/machines.ts`),
 * the one owner of the phone's connecting (a list of machines calls `reachOf` and nothing else):
 * a server of this phone by the port and this app's device token the shell gives at each attempt
 * (started first when it stands stopped; neither is ever shown to a person); an account's computer
 * through the relay as every host reaches one (`computerReach`: by the account with no code, by
 * the log once this app joined it), its row as the account opened onto it. Each attempt is a new
 * transport; nothing here keeps a token.
 */
import { connectDaemon, pageNet } from '@localix-code/runtime'

import type { ComputerList } from '../src/host/computer-list.ts'
import { computerReach } from '../src/host/computer-reach.ts'
import type { PageAccount } from '../src/host/page-account.ts'
import type { ListedMachine } from '../src/host/phone/machines.ts'
import type { PhoneHost } from '../src/host/phone/servers.ts'
import type { Transport } from '../src/host/platform/port.ts'

/** Where each kind of machine is reached from. */
export interface Reaches {
  readonly servers: PhoneHost
  readonly account: PageAccount | null
  /** The account's computers, read again as the app comes back to the front
   *  (`phone/computers.ts`); none until the account opened. */
  readonly computers: ComputerList | null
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
    const account = reaches.account
    const opened = await account?.gate.ready
    if (opened === undefined || account === null)
      throw new UnreachableError('This app has no Localix Account.')
    // A computer away is said by its entry, and reached once the list finds it on its link (its
    // watch while the app is in front, or a read as it comes back); a connection's end has the
    // list read again, as the browser's does.
    const list = reaches.computers
    const row = (device: string) =>
      list === null ? new Promise<never>(() => undefined) : list.online(device)
    const ended = () => void list?.refresh()
    return computerReach({ opened, row, joined: account.gate.joined, local: null, ended })(
      machine.own,
    )()
  },
}

/** A new connection to `machine` at each call, by its kind. */
export const reachOf = (machine: ListedMachine, reaches: Reaches): (() => Promise<Transport>) =>
  KINDS[machine.kind](machine, reaches)
