/**
 * Which computer a window of this computer's app or page is of, and how it reaches each machine
 * of its list (`this-computer-window.tsx`): the side the host gives (this computer's own localixd,
 * a browser's account), the way to the machine shown and to the others, what each window it
 * builds is given, and another machine read quietly for the sheet of where the person works
 * (`machine-browse.ts`).
 */
import type { Scope } from '@localix-code/transport-relay'

import { machineBrowse } from '../src/host/machine-browse.ts'
import type { Listed, MachineSource } from '../src/host/machine-list.ts'
import type { MachineWay } from '../src/host/machine-window.ts'
import { machineWindow } from '../src/host/machine-window.ts'
import type { Hub, Machines } from '../src/host/machines.ts'
import type { PageAccount } from '../src/host/page-account.ts'
import type { Platform, ThisMachine } from '../src/host/platform/port.ts'
import type { WarmWindowPool } from '../src/host/window-pool.ts'
import { THIS } from './this-computer-list.tsx'

/** How the window names the computer: the app's `This Mac`, a browser's `This Computer`. */
export interface Named {
  readonly name: string
  readonly detail: string
  /** What this device is called on the machine's devices list. */
  readonly self: string
}

/**
 * What a browser adds (`this-computer.tsx`): its own Localix Account, the side's and Machines',
 * in place of the machine's; the account's machines listed after this computer; and the way to
 * each of them through the relay.
 */
export interface WebSide {
  readonly account: PageAccount
  readonly others: MachineSource
  /** The way to the account's machine `id`. */
  readonly reach: (id: string) => MachineWay
  /** The page's machines, which hear the network and, under `scope`, the account's tokens. */
  readonly machines: Machines
  readonly scope: Scope
  /** Brings this browser's request to be let in back on screen (`MachinesSlot.join`). */
  readonly join: () => void
  /** Takes a computer off the account's list (`MachinesSlot.remove`). */
  readonly remove: (id: string) => Promise<'removed' | 'linked'>
}

/** Which computer a window is of, and what its page adds. */
export interface ThisSide {
  /** This computer's own localixd; none in a browser. */
  readonly machine: ThisMachine | null
  readonly named?: Named
  readonly web?: WebSide
  /** The account the app signed in to itself (the Mac's), whose account its localixd follows. */
  readonly signed?: PageAccount
  /** Desktop-host machines hub so local windows hear wake/network events like browser windows. */
  readonly machines?: Machines
}

/** How the window reaches the machine it shows. */
export function wayOf(machine: ThisMachine | null, id: string, web: WebSide | null): MachineWay {
  if (machine !== null && id === THIS) return { connect: machine.connect }
  if (web !== null) return web.reach(id)
  const other = machine?.other ?? null
  if (machine === null || other === null) throw new Error('no way to this machine')
  return { connect: () => other(id) }
}

/** What the page gives each window it builds: its account's acts, and the machines it joins. */
export const pageDeps = (side: ThisSide) => {
  const hub = hubOf(side)
  return {
    ...(side.web ? { acts: side.web.account, shown: side.web.account } : { acts: null }),
    ...(hub ? { hub } : {}),
  }
}

/** The probe in the device's pages, where the platform has it, for the window of machine `id`:
 *  every window reads the person's selection through it (the pages are the device's,
 *  `device-pages.ts`), and only this computer's own agents have hands there. */
export const probesOf = ({ pageProbes }: Pick<Platform, 'pageProbes'>, id: string) =>
  pageProbes === null
    ? {}
    : { probes: pageProbes, ...(id === THIS ? { hands: true as const } : {}) }

/** The page's machines the window joins, where it has them. */
export const hubOf = (side: ThisSide): Hub | undefined =>
  side.web
    ? { machines: side.web.machines, scope: side.web.scope }
    : side.machines
      ? { machines: side.machines, scope: null }
      : undefined

/** Another machine of the list for the sheet of where the person works, read quietly. */
export const browseFor = (
  pool: WarmWindowPool,
  side: ThisSide,
  list: readonly Listed[],
  openOn: (machine: string, path: string) => void,
) =>
  machineBrowse({
    list,
    pool,
    hub: hubOf(side),
    window: (other, where) =>
      machineWindow({
        at: where,
        ...wayOf(side.machine, other.id, side.web ?? null),
        ...pageDeps(side),
        quiet: true,
      }),
    openOn,
  })
