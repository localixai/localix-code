/**
 * A server of this phone whose localixd is older than the page needs (the chat's problem then
 * offers Install): where the app's update channel offers the server a newer localixd, Install
 * brings it in and the chat connects again once the server runs; where it offers none, the
 * problem says so in the phone's own words (the general advice, to install one by hand, does not
 * hold for a server the app sets up), with nothing to press that would do nothing. Pure but for
 * the update itself, which is the servers' own.
 */
import type { PhoneServer, PhoneServers, Problem } from '@localix-code/contracts'

import type { PhoneHost } from './servers.ts'

/** What the problem says when the app has no newer localixd for the server. */
export const NO_NEWER =
  'This app has no newer localixd for its servers yet; its next update brings one.'

/** How the phone mends the chat's problem: Install, or saying none is newer; null where the
 *  problem is not a too-old localixd. */
export type TooOldWay = 'install' | 'none-newer' | null

export function tooOldWay(server: PhoneServer | undefined, problem: Problem | null): TooOldWay {
  // The page asks Install only of a localixd that speaks an older protocol than it does.
  if (server === undefined || problem?.actions.includes('install') !== true) return null
  const newer = server.offer.layers.some((each) => each.layer === 'localixd')
  return newer ? 'install' : 'none-newer'
}

/** Install on a server of this phone: its localixd updated, then the chat tried again once the
 *  server runs. */
export async function updateLocalixd(
  servers: Pick<PhoneServers, 'update'> & Pick<PhoneHost, 'ready'>,
  id: string,
  retry: () => void,
): Promise<void> {
  await servers.update(id, 'localixd')
  await servers.ready(id)
  retry()
}
