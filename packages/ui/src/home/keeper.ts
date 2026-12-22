/**
 * The localixd a computer's app keeps for the person (the macOS shell's keeper, TERM-120): which
 * copy the chats use and where it is from, an install or an update while it runs, the last update
 * that failed. A host that keeps none (a browser, a phone) gives no keeper, and nothing of it
 * shows. Settings' words for it are here (`settings-keeper.tsx`); the Event Center has its own
 * (`workspace/events.ts`). Pure.
 */

/** The copy the chats use. */
export interface KeptCopy {
  /** Where it is from, in the person's words ("from your PATH", "kept up to date by Localix Code"). */
  readonly from: string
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
  readonly reveal: () => Promise<void>
}

export const NOTHING_TOLD: KeeperTold = {
  used: null,
  installing: null,
  failed: null,
  looking: true,
}

/** What an update asked for came to, as Settings says it under the copy. */
export function updatedWords(updated: KeeperUpdated): string {
  if ('installed' in updated) return 'Updated: new chats use it.'
  if ('newest' in updated) return 'Up to date.'
  if ('failed' in updated) return updated.failed
  return 'No copy Localix Code installed is here to update: it updates only its own.'
}

/** Settings' first line while there is no copy: the setting up in plain words (TERM-150), never
 *  the engine's name or version. */
export function keeperTitle(told: KeeperTold): string {
  if (told.installing !== null) return 'Updating…'
  return told.looking ? 'Setting Up…' : 'Not Set Up'
}

/** A sentence's first letter in upper case ("Kept up to date by Localix Code"). */
export const capital = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1)
