/**
 * What the machines screen says of the machine in use, each a name and its value, from what the
 * machine said of itself (`ViewState.system`, `machine`, `connection`, `projects`) and the way the
 * host reaches it. What the machine did not say is left out, never guessed.
 */
import type { Phase, ViewState } from '@localix-code/contracts'

import { sizeOf, spanOf } from '../home/machine-section.tsx'
import type { MachineEntry } from './machine-list.ts'
import { WAY_WORDS } from './machine-list.ts'

/** How each phase of the link reads. */
const PHASE_SAID: { readonly [P in Phase]: string } = {
  starting: 'Connecting…',
  ready: 'Connected',
  missing: 'localixd is not installed',
  failed: 'Not reached',
  stopped: 'Stopped',
}

/** The system as a person names it: its own name for its release, else the kernel's family. */
const SYSTEM_NAMES: Readonly<Record<string, string>> = {
  darwin: 'macOS',
  macos: 'macOS',
  linux: 'Linux',
  windows: 'Windows',
  android: 'Android',
}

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
    ['Connection', `${PHASE_SAID[connection.phase]} · ${WAY_WORDS[entry.way]}`],
    [
      'System',
      system
        ? [system.osName ?? SYSTEM_NAMES[system.os] ?? system.os, system.arch]
            .filter(Boolean)
            .join(' · ')
        : '',
    ],
    ['Host Name', system?.hostname ?? ''],
    [
      'Hardware',
      system && system.cpus > 0 ? `${system.cpus} cores · ${memorySaid(system.memory)}` : '',
    ],
    ['localixd', version === '' ? '' : `${version}${up}`],
    ['Projects', projectsSaid(state.projects.map((project) => project.name))],
    ['Agents', connection.harnesses.map((harness) => harness.name).join(', ')],
  ]
  return facts.filter(([, value]) => value !== '')
}
