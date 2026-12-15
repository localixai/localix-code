/**
 * The machines the account's trust log holds, by name (localixd `docs/trust.md`): the computers
 * among its devices, as each wrote its platform (`macos`, `linux`, `windows`), not a browser or a
 * phone's page. Read when the relay lists none on their link, so a window can say which are off.
 */
import type { Reach, Scope, State } from '@localix-code/transport-relay'
import { syncLog, webCrypto } from '@localix-code/transport-relay'

/** The platforms a machine of the account writes; a page or a phone writes another. */
const COMPUTERS: ReadonlySet<string> = new Set(['macos', 'linux', 'windows'])

/** The names of the computers among `state`'s devices, in the order the log added them. */
export const computersOf = (state: State | null): readonly string[] =>
  state === null
    ? []
    : [...state.devices.values()]
        .filter((device) => COMPUTERS.has(device.record.platform))
        .map((device) => device.record.name)

/** The account's computers by name, from its log as the relay gives it now. */
export async function logMachines(reach: Reach, scope: Scope): Promise<readonly string[]> {
  const log = await syncLog(webCrypto, reach, scope)
  return computersOf(log.state)
}
