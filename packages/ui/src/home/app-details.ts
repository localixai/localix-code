/**
 * What a report of a fault needs of this device and the computer in use, as text to paste: chosen
 * fields alone, never a name, a path, an address or an id. Nothing sends it.
 */
import type { ViewState } from '@localix-code/contracts'

type Told = Pick<ViewState, 'connection' | 'system' | 'machine'>

/** `version` is the app's; `agent` the browser's or the shell's own word of itself. */
export function appDetails(version: string, agent: string, state: Told): string {
  const { connection, system } = state
  const { daemon, phase, problem } = connection
  const engine =
    daemon === null ? 'not known' : `${daemon.version} (protocol ${String(daemon.protocol)})`
  return [
    `Localix Code ${version}`,
    `Device: ${agent}`,
    `localixd: ${engine}`,
    `Computer: ${system === null ? 'not known' : `${system.osName ?? system.os} ${system.arch}`}`,
    `Connection: ${phase}${problem?.passing === true ? ', connecting again' : ''}`,
  ].join('\n')
}
