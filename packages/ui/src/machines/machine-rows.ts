/**
 * The account's machines as one list (TERM-121): every machine the window can reach (its host's
 * list, online now) and every machine of the account's trust log the machine in use holds, each
 * once by its device id. The machine in use comes first, then the ones online in the host's
 * order, then the offline ones; browsers and phones are the account's devices, not machines, and
 * stay on the account's page. Any number of machines: the list is filtered by a query, never cut.
 */
import type { AccountDeviceView } from '@localix-code/contracts'

import { entrySaid } from './machine-list.ts'
import type { MachineEntry } from './machine-list.ts'

/** Devices that run no localixd of their own: the account's, not machines. */
const NOT_MACHINES: ReadonlySet<string> = new Set(['browser', 'ios', 'android'])

type MachineStatus = 'here' | 'online' | 'offline'

export interface MachineRow {
  readonly id: string
  readonly name: string
  readonly status: MachineStatus
  /** Its status in a word: In use, Online, Offline. */
  readonly word: string
  /** Its line under the name: how it is reached, or that it cannot be now. */
  readonly said: string
  /** How the window reaches it; none for a machine offline. */
  readonly entry?: MachineEntry
}

const STATUS_WORDS: { readonly [S in MachineStatus]: string } = {
  here: 'In use',
  online: 'Online',
  offline: 'Offline',
}

export function machineRows(
  list: readonly MachineEntry[],
  devices: readonly AccountDeviceView[],
  current: string,
  now: number,
): readonly MachineRow[] {
  const reached = list.map((entry): MachineRow => {
    const status: MachineStatus = entry.id === current ? 'here' : 'online'
    return {
      id: entry.id,
      name: entry.name,
      status,
      word: STATUS_WORDS[status],
      said: entrySaid(entry, now),
      entry,
    }
  })
  const known = new Set(list.map((entry) => entry.id))
  const offline = devices
    .filter((device) => !NOT_MACHINES.has(device.platform) && !known.has(device.id))
    // The machine in use is the one whose log this is: it is listed already, by its own way.
    .filter((device) => !device.here)
    .map((device): MachineRow => ({
      id: device.id,
      name: device.name,
      status: 'offline',
      word: STATUS_WORDS.offline,
      said: 'Not reachable now',
    }))
  const here = reached.filter((row) => row.id === current)
  return [...here, ...reached.filter((row) => row.id !== current), ...offline]
}

/** A text as a search compares it: no case, no accents. */
const fold = (text: string): string => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()

/** The rows whose name holds every word of `query`, in case and accents alike. */
export function matching(rows: readonly MachineRow[], query: string): readonly MachineRow[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return rows
  return rows.filter((row) => words.every((word) => fold(row.name).includes(word)))
}
