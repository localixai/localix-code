/**
 * What the plugin and the chat's page say to each other. The page runs in a frame of the chat's
 * leaf, so neither's styles reach the other; once the frame has loaded, the plugin hands it a port
 * with `Start`, and both speak over it. The page draws and says what the person does (`Intent`);
 * the plugin runs the client and answers (`HostMessage`), as an editor's extension does.
 */
import type { HostMessage, Intent } from '@localix-code/contracts'

/** Where in Obsidian the chat is: a side dock, or a tab among the notes. */
export type Place = 'sidebar' | 'editor'

export const START = 'localix.start'

/** The first message, with the port. `saved` is what the page kept of itself last time. */
export interface Start {
  readonly type: typeof START
  readonly saved: unknown
  readonly place: Place
}

export type ToPage =
  | { readonly type: 'host'; readonly message: HostMessage }
  /** Obsidian's theme changed: its colours are read again. */
  | { readonly type: 'dress' }
  | { readonly type: 'place'; readonly place: Place }

export type FromPage =
  | { readonly type: 'intent'; readonly intent: Intent }
  /** The page's route and drafts, to be given back when it is loaded again. */
  | { readonly type: 'saved'; readonly saved: unknown }
  /** The keyboard came into the page: its leaf is the active one. */
  | { readonly type: 'focused' }
  /** Something was dropped that only Obsidian can read (its own link to a note). */
  | { readonly type: 'dropped'; readonly text: string }
  /** Something the page could not do, for the plugin's log. */
  | { readonly type: 'warn'; readonly text: string }
  /** A web address the person opened. */
  | { readonly type: 'browse'; readonly url: string }
