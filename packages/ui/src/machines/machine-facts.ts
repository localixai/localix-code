/**
 * What the machines screen says of the machine in use, each a name and its value, from what the
 * machine said of itself (`ViewState.system`, `machine`, `connection`, `projects`) and the way the
 * host reaches it. What the machine did not say is left out, never guessed. Its agents are not among
 * them: they have a page of their own.
 */
import type { ViewState } from '@localix-code/contracts'

import { sizeOf, spanOf } from '../home/machine-section.tsx'
import { machineSaid } from '../home/machine-words.ts'
import type { MachineEntry } from './machine-list.ts'
import { FAR_WAYS, WAY_WORDS } from './machine-list.ts'

/** Each system by its own name. */
const SYSTEM_NAMES: Readonly<Record<string, string>> = {
  darwin: 'macOS',
  macos: 'macOS',
  linux: 'Linux',
  windows: 'Windows',
  ios: 'iOS',
  android: 'Android',
}

/** A system as a person names it; as it was said where it has no name here. */
export const systemOf = (platform: string): string => SYSTEM_NAMES[platform] ?? platform

/** The machine's system and its chip: its own name for its release, else the system's; empty where
 *  it did not say. */
export const systemSaid = (system: ViewState['system']): string =>
  system ? [system.osName ?? systemOf(system.os), system.arch].filter(Boolean).join(' · ') : ''

/** Memory as it is sold: whole gigabytes past one, else as a size. */
const memorySaid = (bytes: number): string =>
  bytes >= 2 ** 30 ? `${Math.round(bytes / 2 ** 30)} GB` : sizeOf(bytes)

/** The projects as their row says them: the first three names and how many more. */
function projectsSaid(names: readonly string[]): string {
  if (names.length === 0) return 'None yet'
  const first = names.slice(0, 3).join(', ')
  return names.length > 3 ? `${first} +${names.length - 3}` : first
}

/** The facts of the machine in use, in the order the screen shows them. */
export function machineFacts(
  state: ViewState,
  entry: MachineEntry,
  now: number,
): ReadonlyArray<readonly [string, string]> {
  const { system, machine, connection } = state
  const version = machine?.version ?? connection.daemon?.version ?? ''
  const started = machine ? Date.parse(machine.startedAt) : Number.NaN
  const up = Number.isNaN(started) ? '' : `, up ${spanOf((now - started) / 1000)}`
  const facts: Array<readonly [string, string]> = [
    ['Connection', `${machineSaid(state, FAR_WAYS[entry.way]).link} · ${WAY_WORDS[entry.way]}`],
    ['System', systemSaid(system)],
    ['Host Name', system?.hostname ?? ''],
    [
      'Hardware',
      system && system.cpus > 0 ? `${system.cpus} cores · ${memorySaid(system.memory)}` : '',
    ],
    ['Version', version === '' ? '' : `${version}${up}`],
    ['Projects', projectsSaid(state.projects.map((project) => project.name))],
  ]
  return facts.filter(([, value]) => value !== '')
}
