/**
 * What a host's shell gives the small window over other apps (docs/ui.md "Over other apps"): the window itself, shown, moved and put away; the agent and the session are the
 * page's own (`machine-window.ts`). What the shell tells is parsed where it comes in
 * (`apps/web` `tauri-spot.ts`).
 */

import type { ShelfPlace } from '../../lib/screen-edge.ts'
import type { Notch } from '../../shelf/shelf-room.ts'
import type { Part, Room } from '../../shelf/shelf-room.ts'

/** What is open in Localix Code: the chat, its own folder, and what a new one starts with to be of the
 *  same agent. `folder` is always there: the shell has one for no project. */
export interface SpotNow {
  /** Null: a new chat is, that nothing was asked in. */
  readonly session: string | null
  readonly project: string | null
  readonly folder: string
  readonly harness: string | null
  readonly options: readonly { readonly option: string; readonly value: string }[]
}

/** By what the window opens from its page: the pointer that rests on the shelf, which has a look at the chat and gives it no keys; or something the
 *  person speaks to, which goes along with them. */
export type SpotOpens = 'pointed' | 'along'

/** The room the shelf has in the window, and where its middle is in that. */
export interface SpotPlace extends Room {
  readonly middle: number
  /** So much at the far end is the Dock's, which the chat leaves clear. */
  readonly dock: number
  /** The notch it grows out of; null, there is none where it is. */
  readonly notch: Notch | null
}

export type SpotTold =
  | {
      readonly kind: 'opened'
      /** Which opening this is, by the shell's count: what is told of an earlier one is over. */
      readonly opening: number
      /** `called`: by its shortcut, or from Localix Code. */
      readonly by: SpotOpens | 'called'
      readonly now: SpotNow
    }
  /** The person clicked in the app under the open window. */
  | { readonly kind: 'touched'; readonly opening: number }
  /** The shelf is there from now on: the person drags it, or has gone to another screen. */
  | { readonly kind: 'place'; readonly place: SpotPlace }
  /** The person has dragged the shelf to that edge of the screen. */
  | { readonly kind: 'edge'; readonly edge: ShelfPlace }
  /** The key that calls the window is held down, or, held, was let go. */
  | { readonly kind: 'held'; readonly is: boolean }
  /** The person has come to Localix Code's own window. */
  | { readonly kind: 'home' }
  /** What is open changed: the next session is made ready for it. */
  | { readonly kind: 'now'; readonly now: SpotNow }
  /** It was to open, and cannot just now. */
  | { readonly kind: 'unopened' }
  /** The person is done with the window: the shortcut again, or another app. */
  | { readonly kind: 'closed' }

export type SpotOpened = Extract<SpotTold, { kind: 'opened' }>

/** What is done about each thing that is told. */
export type SpotHears = {
  readonly [K in SpotTold['kind']]: (what: Extract<SpotTold, { kind: K }>) => void
}

/** What the page draws. */
export interface SpotDrawn {
  readonly edge: ShelfPlace
  /** So deep a strip of the screen it needs, inward from the edge. */
  readonly deep: number
  /** So much of the shelf, along the edge, is to stay on the screen. */
  readonly span: number
  /** The chat stands beside the shelf, or goes on unseen behind a call's bar. */
  readonly open: boolean
  readonly keys: boolean
  /** Nothing there goes on or waits: over a full screen it is not wanted. */
  readonly quiet: boolean
}

/** What becomes of the window that is left: its chat goes back into the shelf; it stays as it is, on its way over another app; or it goes out of
 *  sight. */
type SpotLeaves = 'folds' | 'stays' | 'goes'

export interface SpotPort {
  /** Hears what the shell tells, until the returned call. */
  readonly hear: (heard: (told: SpotTold) => void) => () => void
  /** Shows the window with what its page draws now. */
  readonly stands: (drawn: SpotDrawn) => void
  /** Where the page is drawn, the body of the shelf first, by which that is dragged: the window takes the pointer there alone, and the rest
   *  is the app's under it. */
  readonly parts: (drawn: readonly Part[]) => void
  /** Opens the window over the app in front. */
  readonly open: (how: SpotOpens) => void
  /** The keys are the app's again. `opening`: the one it was; a later one stays. */
  readonly leave: (opening: number | null, how: SpotLeaves) => void
  /** Has Localix Code's window show that chat, null a new one, and this window go to its place there; `front`, that
   *  window comes in front for it. */
  readonly home: (session: string | null, folder: string, front: boolean) => void
  /** Shows Localix Code's Settings at the languages that can be spoken. */
  readonly voices: () => void
  /** What went wrong and is not the person's to mend, for the log. */
  readonly warn: (text: string) => void
}
