/**
 * The account's machines as one list (TERM-121): every machine the window can reach (its host's
 * list, online now) and every machine of the account's trust log the machine in use holds, each
 * once by its device id. The machine in use comes first, then the ones online in the host's
 * order, then the offline ones; browsers and phones are the account's devices, not machines, and
 * stay on the account's page. Any number of machines: the list is filtered by a query, never cut.
 */
import type { AccountDeviceView, ComputerStateKind } from '@localix-code/contracts'
import { answersNow } from '@localix-code/contracts'

import { ago } from '../home/app-updates.ts'
import { STATE_WORD } from '../home/machine-words.ts'
import { entrySaid } from './machine-list.ts'
import type { MachineEntry } from './machine-list.ts'

/** Devices that run no localixd of their own: the account's, not machines. */
const NOT_MACHINES: ReadonlySet<string> = new Set(['browser', 'ios', 'android'])

type MachineStatus = 'here' | 'online' | 'offline'
type MachineTone = 'ok' | 'warning' | 'error' | 'offline'

export interface MachineRow {
  readonly id: string
  readonly name: string
  readonly status: MachineStatus
  /** Semantic status dot tone: healthy green, attention warning, refused error, or offline hollow. */
  readonly tone: MachineTone
  /** Whether the user can switch directly to this computer right now (reachable and not current). */
  readonly canSwitch: boolean
  /** OS platform when known (`macos`, `linux`, `windows`, `android`). */
  readonly platform?: string | null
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

/** Whether a machine of each status can be opened now. */
export const REACHED: { readonly [S in MachineStatus]: boolean } = {
  here: true,
  online: true,
  offline: false,
}

/** Whether a computer in each state can be reached now (TERM-150). */
const STATE_STATUS: { readonly [K in ComputerStateKind]: MachineStatus } = {
  ready: 'online',
  remote_off: 'offline',
  offline: 'offline',
  needs_update: 'online',
  joining: 'online',
  not_let_in: 'online',
}

const STATE_TONE: { readonly [K in ComputerStateKind]: MachineTone } = {
  ready: 'ok',
  remote_off: 'offline',
  offline: 'offline',
  needs_update: 'warning',
  joining: 'warning',
  not_let_in: 'error',
}

/** A computer of the account's list as a row: its state in words, and when it was last seen
 *  while away; never the way to it or its version. */
function computerRow(entry: MachineEntry, current: string, now: number): MachineRow | null {
  const { state } = entry
  if (state === undefined) return null
  // "In use" is for the computer in use that answers; one that cannot says its state, as the
  // window does.
  const reachable = answersNow(state)
  const here = entry.id === current && reachable
  const seen = 'seen' in state && state.seen !== null ? `Last seen ${ago(state.seen, now)}` : ''
  return {
    id: entry.id,
    name: entry.name,
    status: here ? 'here' : STATE_STATUS[state.kind],
    tone: here ? 'ok' : STATE_TONE[state.kind],
    canSwitch: reachable && entry.id !== current,
    ...(entry.platform !== undefined ? { platform: entry.platform } : {}),
    word: here ? STATUS_WORDS.here : STATE_WORD[state.kind],
    said: seen,
    entry,
  }
}

/** Whether a status is the machine in use's. */
export const IN_USE: { readonly [S in MachineStatus]: boolean } = {
  here: true,
  online: false,
  offline: false,
}

export function machineRows(
  list: readonly MachineEntry[],
  devices: readonly AccountDeviceView[],
  current: string,
  now: number,
): readonly MachineRow[] {
  // The account's computers say their own state; nothing of the log is added beside them.
  if (list.length > 0 && list.every((entry) => entry.state !== undefined)) {
    const rows = list.flatMap((entry) => computerRow(entry, current, now) ?? [])
    return [
      ...rows.filter((row) => row.id === current),
      ...rows.filter((row) => row.id !== current),
    ]
  }
  const reached = list.map((entry): MachineRow => {
    const status: MachineStatus = entry.id === current ? 'here' : 'online'
    return {
      id: entry.id,
      name: entry.name,
      status,
      tone: 'ok',
      canSwitch: entry.id !== current,
      ...(entry.platform !== undefined ? { platform: entry.platform } : {}),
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
      tone: 'offline',
      canSwitch: false,
      platform: device.platform,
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

/** A machine this device runs itself: this computer's localixd, a server of this phone. */
export const isOwn = (row: MachineRow): boolean =>
  row.entry !== undefined && row.entry.way !== 'relay' && row.entry.way !== 'direct'

/**
 * A machine's one line under its name on a list, in words: its state (a phone's own server says
 * its own: Running, Stopped, Installing 40%), never the way to it, an engine's version or an id
 * (TERM-150: those are under a computer's Advanced).
 */
export function rowLine(row: MachineRow): string {
  const entry = row.entry
  if (entry === undefined) return STATUS_WORDS.offline
  // A computer of the account's list says its state, and when it was last seen while away.
  if (entry.state !== undefined) return [row.word, row.said].filter(Boolean).join(' · ')
  if (entry.way === 'phone') return entry.detail || STATUS_WORDS.online
  return row.word
}
