/**
 * What the chat shows for the daemon's phase. A daemon that never answered has nothing to keep, so
 * its page stands alone; a daemon that answered and then went away (stopped, restarted, its machine
 * asleep) leaves the chat as it was under the page that says so, so the chat, its scroll and its
 * draft are there again the moment it comes back, with nothing loaded twice or moved.
 */
import type { Phase } from '@localix-code/contracts'

/** The chat alone, the connection page alone, or the chat kept under the page. */
export type ConnectionFace = 'chat' | 'connection' | 'kept'

/** The phases in which the daemon cannot be talked to. */
const DOWN: { readonly [P in Phase]: boolean } = {
  starting: false,
  ready: false,
  missing: true,
  failed: true,
  stopped: true,
}

/** The face for `phase`, given whether the daemon answered before in this page. */
export function faceOf(phase: Phase, reached: boolean): ConnectionFace {
  if (!DOWN[phase]) return 'chat'
  return reached ? 'kept' : 'connection'
}
