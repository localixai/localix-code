/**
 * One machine list on every host (TERM-122): what a window's list holds, and an account's machine
 * as one entry of it however the host learned of it (the relay's list in a browser, this Mac's
 * localixd in the app, the phone's account). In a browser the account's machines are each reached
 * through the relay (or this computer's own port, which the connection tries first for a machine
 * that may be here); the one whose key answers on this computer's port (`machineHere`, an `IK`
 * knock with no code) is This Computer: first, by its own id, its own name kept beside the place.
 * There is no other way onto the list.
 */
import type { MachineEntry } from '@localix-code/ui'

import type { AccountMachine } from './account-machines.ts'

/** A machine of the window's list, with the folder its projects start in (none for another). */
export type Listed = MachineEntry & { readonly root: string }

/** A list that changes: the machines now, and each change. */
export interface MachineSource {
  readonly now: () => readonly Listed[]
  readonly subscribe: (listener: () => void) => () => void
  /** Reads the list again, on an event (a computer just joined); none where it cannot be. */
  readonly refresh?: () => Promise<void>
}

/** What of an account's machine its entry shows, however the host learned of it. */
interface Known {
  readonly device: string
  readonly name: string
  /** localixd's version; empty where it was not said. */
  readonly version: string
  /** When its link came, ms since the epoch; NaN where it was not said. */
  readonly seen: number
}

/** An account's machine as an entry of the list, reached through the relay; `detail` says where. */
export const entryOf = (machine: Known, detail: string): Listed => ({
  id: machine.device,
  name: machine.name,
  detail,
  root: '',
  way: 'relay',
  ...(machine.version === '' ? {} : { version: machine.version }),
  ...(Number.isNaN(machine.seen) ? {} : { seen: machine.seen }),
})

/** A machine the relay lists, as an entry: where it is by its hostname. */
export const relayEntry = (machine: AccountMachine): Listed =>
  entryOf({ ...machine, seen: machine.since * 1000 }, machine.hostname)

/** The account's machines, the one on this computer (`here`) first and named `named`. */
export function accountList(
  machines: readonly AccountMachine[],
  here: string | null,
  named: string,
): readonly Listed[] {
  const mine = machines.find((machine) => machine.device === here)
  const rest = machines.filter((machine) => machine !== mine).map(relayEntry)
  if (mine === undefined) return rest
  return [{ ...relayEntry(mine), name: named, detail: mine.name, way: 'this' }, ...rest]
}

/** A list that stays as it was made: the account's machines, read once the way in opened. */
const listOf = (list: readonly Listed[]): MachineSource => ({
  now: () => list,
  subscribe: () => () => undefined,
})

/** A list read again on an event: the first read given, each later one by `read`, told to every
 *  listener as it comes. A read that fails keeps the list as it was. */
export function readAgain(
  first: readonly Listed[],
  read: () => Promise<readonly Listed[]>,
): MachineSource {
  let list = first
  const heard = new Set<() => void>()
  return {
    now: () => list,
    subscribe: (listener) => {
      heard.add(listener)
      return () => {
        heard.delete(listener)
      }
    },
    refresh: () =>
      read().then(
        (next) => {
          list = next
          for (const listener of heard) listener()
        },
        () => undefined,
      ),
  }
}

/** A list with no machine, for a window that lists none. */
export const NO_MACHINES: MachineSource = listOf([])
