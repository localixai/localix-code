/**
 * The localixd a computer's app keeps for the person (the macOS shell's keeper, TERM-120): which
 * copy the chats use and where it is from, an install or an update while it runs, the last update
 * that failed. A host that keeps none (a browser, a phone) gives no keeper, and nothing of it
 * shows. The status bar's item is worded here from what the keeper tells: nothing at rest (the
 * version is under This Computer's Advanced), "Updating…" with the working ring, "Update Failed"
 * with its dot orange; each opens Settings. Pure.
 */

/** The copy the chats use. */
export interface KeptCopy {
  readonly program: string
  /** Its path as the person reads it: their home as `~`. */
  readonly shown: string
  /** What it says it is; null for a build of the person's own. */
  readonly version: string | null
  /** Where it is from, in the person's words ("from your PATH", "kept up to date by Localix Code"). */
  readonly from: string
  /** Whether the app keeps it up to date (a copy in localixd's own home). */
  readonly kept: boolean
}

/** What the keeper tells. */
export interface KeeperTold {
  readonly used: KeptCopy | null
  /** The version being installed, while an install or an update runs. */
  readonly installing: string | null
  /** Why the last update did not go through. */
  readonly failed: string | null
  /** The first look at the app's start is still under way. */
  readonly looking: boolean
}

/** What an update asked for came to. */
export type KeeperUpdated =
  | { readonly installed: string }
  | { readonly newest: string }
  | { readonly failed: string }
  | { readonly notKept: true }

/** The keeper, through the host's shell. */
export interface Keeper {
  readonly told: () => Promise<KeeperTold>
  /** Calls `heard` with each change; answers the way to stop. */
  readonly watch: (heard: (told: KeeperTold) => void) => () => void
  readonly install: () => Promise<KeeperTold>
  readonly update: () => Promise<KeeperUpdated>
  readonly restart: () => Promise<void>
  readonly reveal: () => Promise<void>
}

export const NOTHING_TOLD: KeeperTold = {
  used: null,
  installing: null,
  failed: null,
  looking: true,
}

/** How the item reads: at rest, at work (the working ring), waiting on the person (the dot). */
type KeeperTone = 'quiet' | 'busy' | 'warn'

/** The status bar's localixd item. */
export interface KeeperItem {
  readonly words: string
  /** Its tooltip and its name for assistive tools. */
  readonly said: string
  readonly tone: KeeperTone
}

/** The item for what the keeper told; null until it has found a copy and installs none. */
export function keeperItem(told: KeeperTold): KeeperItem | null {
  if (told.installing !== null)
    return { words: 'Updating…', said: 'Localix Code is updating: open Settings', tone: 'busy' }
  if (told.used === null) return null
  // At rest the foot says nothing of it: its version is under This Computer's Advanced alone.
  if (told.failed !== null)
    return { words: 'Update Failed', said: `${told.failed}: open Settings`, tone: 'warn' }
  return null
}

/** What an update asked for came to, as Settings says it under the copy. */
export function updatedWords(updated: KeeperUpdated): string {
  if ('installed' in updated) return 'Updated: new chats use it.'
  if ('newest' in updated) return 'Up to date.'
  if ('failed' in updated) return updated.failed
  return 'No copy Localix Code installed is here to update: it updates only its own.'
}

/** Settings' first line: the engine's state in plain words (TERM-150), never its name or
 *  version. */
export function keeperTitle(told: KeeperTold): string {
  if (told.installing !== null) return 'Updating…'
  if (told.used === null) return told.looking ? 'Setting Up…' : 'Not Set Up'
  return 'Running'
}

/** A sentence's first letter in upper case ("Kept up to date by Localix Code"). */
export const capital = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1)
