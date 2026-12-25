/**
 * The phone app's one list of computers (TERM-182): the servers the phone runs for itself, then the
 * computers of the person's Localix Account. A server is told by its id, which the shell gives; a
 * computer by its device's. Pure: both lists come in.
 */
import type { PhonePhase, PhoneServer } from '@localix-code/contracts'

import type { Listed } from '../machine-list.ts'

/** Where new chats start on a server: the folder its setup makes for the person's work
 *  (`src-tauri/plugins/servers/src/guest.rs`). */
const PROJECTS = '/root/projects'

/** Whether a window may stand on a server in each phase: one that starts again (it brought itself up
 *  to date) comes back by itself, so the window waits for it. */
const STANDS: { readonly [P in PhonePhase]: boolean } = {
  stopped: false,
  installing: true,
  starting: true,
  running: true,
  stopping: false,
  failed: false,
}

export const stands = (server: PhoneServer): boolean => STANDS[server.phase]

/** A server as the window lists its computers. */
const ofServer = ({ id, name, phase }: PhoneServer): Listed => ({
  id,
  name,
  ...(phase === 'running' ? {} : { rest: 'Stopped' }),
  detail: 'On this phone',
  root: PROJECTS,
  way: 'this',
})

/** The servers whose setup is done, then the account's computers. */
export const phoneList = (
  servers: readonly PhoneServer[],
  computers: readonly Listed[],
): readonly Listed[] => [...servers.filter((each) => each.installed).map(ofServer), ...computers]
