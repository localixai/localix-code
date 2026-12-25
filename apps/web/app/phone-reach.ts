/**
 * How the phone app reaches a computer of its list: a server of its own by the loopback port and this
 * app's token, which the shell gives at each attempt (`phone/servers.ts`); a computer of the account
 * through the relay, as every host reaches one (`computerReach`: by the account with no code, by the
 * log once this app joined it). Each attempt is a new transport; nothing here keeps a token.
 */
import { connectDaemon, pageNet } from '@localix-code/runtime'

import type { ComputerList } from '../src/host/computer-list.ts'
import { carriersOf } from '../src/host/carriers.ts'
import { computerReach } from '../src/host/computer-reach.ts'
import type { PageAccount } from '../src/host/page-account.ts'
import type { MachineWay } from '../src/host/machine-window.ts'
import type { PhoneHost } from '../src/host/phone/servers.ts'

/** What the phone reaches its computers by. */
export interface Reaches {
  readonly servers: PhoneHost
  readonly account: PageAccount
  /** The account's computers, read again as the app comes back to the front
   *  (`phone/computers.ts`); none while the sign-in is put off. */
  readonly computers: ComputerList | null
}

/** Whether `id` is a server of this phone. */
export const isServer = ({ servers }: Reaches, id: string): boolean =>
  servers.snapshot().some((each) => each.id === id)

const toServer = (id: string, { servers }: Reaches): MachineWay => ({
  connect: async () => connectDaemon(await servers.ready(id), pageNet, globalThis.location.origin),
})

/** A computer away is said by its entry, and reached once the list finds it on its link (its watch
 *  while the app is in front, or a read as it comes back); a connection's end has the list read
 *  again, as the browser's does. */
function toComputer(id: string, { account, computers }: Reaches): MachineWay {
  const way = account.gate.ready.then((opened) => {
    if (computers === null) throw new Error('Sign in to reach this computer.')
    return computerReach({
      opened,
      row: computers.online,
      joined: account.gate.joined,
      local: null,
      ended: () => void computers.refresh(),
    })(id)
  })
  // Said where it is asked for: at each attempt, never as a failure nobody waits on.
  way.catch(() => undefined)
  return {
    relayed: true,
    connect: Object.assign(async () => (await way).connect(), { streams: carriersOf(id) }),
    prepare: async () => (await way).prepare?.(),
  }
}

/** The way to the computer `id`: a new connection at each attempt. */
export const reachOf = (id: string, reaches: Reaches): MachineWay =>
  isServer(reaches, id) ? toServer(id, reaches) : toComputer(id, reaches)
