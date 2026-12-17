/**
 * One machine list on every host (TERM-122, TERM-150): what a window's list holds, and an
 * account's machine as one entry of it however the host learned of it (the relay's list of the
 * account's computers in a browser, with each one's state; this Mac's localixd in the app; the
 * phone's account). In a browser the account's machines are each reached
 * through the relay (or this computer's own port, which the connection tries first for a machine
 * that may be here); the one whose key answers on this computer's port (`machineHere`, an `IK`
 * knock with no code) is This Computer: first, by its own id, its own name kept beside the place.
 * There is no other way onto the list.
 */
import type { Computer, ComputerFacts } from '@localix-code/contracts'
import { computerState } from '@localix-code/contracts'
import type { MachineEntry } from '@localix-code/ui'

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

/** What the page knows of each computer beyond its row (this device's request to the log). */
export type FactsOf = (computer: Computer) => ComputerFacts

/** A computer of the account as an entry: where it is by its hostname, when it came (or was last
 *  seen, away), and its state. */
export const relayEntry = (computer: Computer, facts: ComputerFacts): Listed => ({
  ...entryOf({ ...computer, seen: (computer.since ?? computer.seen) * 1000 }, computer.hostname),
  state: computerState(computer, facts),
  admission: computer.admission,
  ...(computer.platform === null ? {} : { platform: computer.platform }),
})

/** The account's computers, the one on this computer (`here`) first and named `named`. */
export function accountList(
  computers: readonly Computer[],
  here: string | null,
  named: string,
  facts: FactsOf,
): readonly Listed[] {
  const mine = computers.find((computer) => computer.device === here)
  const rest = computers
    .filter((computer) => computer !== mine)
    .map((computer) => relayEntry(computer, facts(computer)))
  if (mine === undefined) return rest
  const own = relayEntry(mine, facts(mine))
  return [{ ...own, name: named, detail: mine.name, way: 'local' }, ...rest]
}

/** A list that stays as it was made: the account's machines, read once the way in opened. */
const listOf = (list: readonly Listed[]): MachineSource => ({
  now: () => list,
  subscribe: () => () => undefined,
})

/** A list with no machine, for a window that lists none. */
export const NO_MACHINES: MachineSource = listOf([])
