/**
 * What the chat shows for the daemon's phase. A daemon that never answered has nothing to keep, so
 * its page stands alone; a daemon that answered and then went away (stopped, restarted, its machine
 * asleep) leaves the chat as it was under the page that says so, so the chat, its scroll and its
 * draft are there again the moment it comes back, with nothing loaded twice or moved.
 */
import type { Phase } from '@localix-code/contracts'

/**
 * The chat alone, the connection page alone, or the chat kept under the page. A drop the client
 * mends by itself (`Problem.passing`: the link connecting again, a token refreshed) is the chat as
 * it was with nothing over it: the person sees no drop, only, if it lasts, the drop that is not
 * passing any more.
 */
export type ConnectionFace = 'chat' | 'connection' | 'kept'

/** The phases in which the daemon cannot be talked to, and no answer is coming. */
export const DOWN: { readonly [P in Phase]: boolean } = {
  starting: false,
  ready: false,
  missing: true,
  failed: true,
  stopped: true,
}

/** The face for `phase`, given whether the daemon answered before in this page and whether the
 *  drop is one the client mends by itself. */
export function faceOf(phase: Phase, reached: boolean, passing = false): ConnectionFace {
  if (!DOWN[phase]) return 'chat'
  if (!reached) return 'connection'
  return passing ? 'chat' : 'kept'
}
