/**
 * A chat's rows while its history is fetched again. When the daemon comes back (stopped and
 * started, restarted, its machine awake) the chat's history is replayed from the start: shown as
 * it arrives, the chat would empty and fill again under the person's eyes. Until the replay is
 * whole, the rows last seen live stay; the new ones take their place at once when it ends, the
 * same rows with the same ids, so nothing moves. A chat opened for the first time has nothing
 * seen live, and its history shows as it comes, as before.
 */
import type { SessionView } from '@localix-code/contracts'

/** The rows to show: `items`, or those seen live before (`held`) while the chat is not live. */
export function steadyItems<T>(
  open: SessionView['open'],
  items: readonly T[],
  held: readonly T[] | null,
): readonly T[] {
  if (open === 'live' || held === null) return items
  return held
}
