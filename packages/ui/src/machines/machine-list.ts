/**
 * The machines a window can reach, as its host knows them, and what the machines screen says of
 * each in words. The host knows a machine before reaching it (its name, the way to it, when its
 * link came); the machine in use says the rest itself (`ViewState.system`, `machine`, `devices`).
 * A host lists them in its own order, this computer (or this phone's own server) first.
 */
import type { ReactNode } from 'react'

import { ago } from '../home/app-updates.ts'

/**
 * How the window reaches a machine: this computer's own localixd (`this`, over its socket or
 * loopback port), a server this phone runs (`phone`), a daemon on this computer's loopback port
 * (`local`), straight at its address (`direct`), or through the account's relay (`relay`).
 */
const MACHINE_WAYS = ['this', 'phone', 'local', 'direct', 'relay'] as const
export type MachineWay = (typeof MACHINE_WAYS)[number]

/** The ways that reach a machine from afar; the rest are a localixd of this device. */
export const FAR_WAYS: { readonly [W in MachineWay]: boolean } = {
  this: false,
  phone: false,
  local: false,
  direct: true,
  relay: true,
}

/** A machine of the list, as the crumbs' machine step lists it too (`CrumbServer`). */
export interface MachineEntry {
  readonly id: string
  readonly name: string
  /** Where it is, as the crumbs' menu says it. */
  readonly detail: string
  readonly way: MachineWay
  /** localixd's version, where the host knows it without reaching the machine (the relay's list). */
  readonly version?: string
  /** When its link came or it was last seen (ms since the epoch), where the host knows it. */
  readonly seen?: number
}

/** localixd's own line on a machine's page, under `word` where its host knows the machine's
 *  state better than the link (a server of this phone says its shell's phase); with no word, the
 *  link's own. */
export type StatusLine = (word?: string) => ReactNode

/** A host's own parts of a machine's page. `status` draws the page's first line, given
 *  localixd's line to show under the host's own word while the machine runs. */
interface OwnParts {
  readonly status?: (link: StatusLine) => ReactNode
  readonly top: ReactNode
  readonly end: ReactNode
}

/** What a host gives the machines screen: its list and what it can do with them. */
export interface MachinesSlot {
  readonly list: readonly MachineEntry[]
  /** The machine this window is on, by its id. */
  readonly current: string
  /** Opens another machine in this window. */
  readonly pick: (id: string) => void
  /** Adds a machine; none where the host cannot. */
  readonly add?: () => void
  /** Reads the account's machines again (a computer just joined the account); resolves once the
   *  list is read. None where the host's list follows itself or cannot be read again. */
  readonly refresh?: () => Promise<void>
  /** Forgets a machine on this device (a pairing undone); none where the host keeps no such
   *  record of it. Resolves once it is forgotten. */
  readonly forget?: (id: string) => Promise<void>
  /** The way to a machine's own sheet (a phone's server: stop, remove, its keys), or null for a
   *  machine that has none. */
  readonly manage?: (id: string) => (() => void) | null
  /** What the host itself does to a machine it runs (a phone's own server), as the parts of that
   *  machine's page: `top` under its state (start or stop), `end` after its pages (rename,
   *  repair, remove last). Null for a machine the host runs none of. Takes `manage`'s place. */
  readonly own?: (id: string) => OwnParts | null
  /** What this device is called on the devices list ("This browser", "This Mac"). */
  readonly self?: string
  /**
   * The window's Localix Account is the host's own (a browser signed in itself, its machines
   * listed here): the list shows it as a row of its own whether or not a machine is reached, and
   * the machine's own account row is left out, so one account is shown, not two.
   */
  readonly account?: true
}

/** How each way reads in a machine's line. */
export const WAY_WORDS: { readonly [W in MachineWay]: string } = {
  this: 'This computer',
  phone: 'On this phone',
  local: 'On this computer',
  direct: 'Direct',
  relay: 'Through the relay',
}

/** A machine's line under its name: the way to it, its localixd and when it was seen. */
export function entrySaid(entry: MachineEntry, now: number): string {
  return [
    WAY_WORDS[entry.way],
    entry.version === undefined ? null : `localixd ${entry.version}`,
    entry.seen === undefined ? null : `since ${ago(entry.seen, now)}`,
  ]
    .filter((part) => part !== null)
    .join(' · ')
}
