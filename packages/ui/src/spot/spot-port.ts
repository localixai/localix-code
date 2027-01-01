/**
 * What a host's shell gives the small window over other apps (docs/ui.md "Over other apps"): which app is
 * in front, and the window itself, shown, moved and put away; the agent and the session are the
 * page's own (`machine-window.ts`). What the shell tells is parsed where it comes in
 * (`apps/web` `tauri-spot.ts`).
 */

import type { Edge } from '../shelf/shelf-item.ts'
import type { Part } from '../shelf/shelf-room.ts'

/** An app of the person's, as the system's workspace knows it: nothing of what it shows is known. */
export interface SpotApp {
  /** The system's id of it, or its name where it has none. */
  readonly id: string
  readonly name: string
}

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

export type SpotTold =
  | {
      readonly kind: 'opened'
      /** Which opening this is, by the shell's count: what is told of an earlier one is over. */
      readonly opening: number
      /** The chat it is opened with (`bring`, `open`); null, whichever goes on. */
      readonly from: string | null
      /** The person asked for it, and it has the keys. */
      readonly asked: boolean
      /** The app it stands over. */
      readonly app: SpotApp
      readonly now: SpotNow
    }
  /** The person clicked in the app under the open window. */
  | { readonly kind: 'touched'; readonly opening: number }
  /** The person has dragged the folded window to that edge of the screen. */
  | { readonly kind: 'edge'; readonly edge: Edge }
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

interface SpotSize {
  readonly width: number
  readonly height: number
  readonly keys: boolean
  /** Folded, at that edge of the screen: it stands over every app and never takes the keys; null, it is open. */
  readonly folded: {
    readonly edge: Edge
    /** So much of it along the edge, from its middle, is to stay on the screen: the window is larger, and clear there. */
    readonly span: number
  } | null
  /** Nothing there goes on or waits: over a full screen it is not wanted. */
  readonly quiet: boolean
}

/** What becomes of the window that is left: it fades, and is drawn folded in a moment; it stays in sight as it is, on its way over another
 *  app; or it goes out of sight. */
export type SpotLeaves = 'folds' | 'stays' | 'goes'

export interface SpotPort {
  /** Hears what the shell tells, until the returned call. */
  readonly hear: (heard: (told: SpotTold) => void) => () => void
  /** The picture of an app, as an address a page can show. */
  readonly icon: (app: SpotApp) => Promise<string>
  /** Shows the window at the size its page is drawn; `keys`, it takes the keyboard. */
  readonly size: (size: SpotSize) => void
  /** Where the folded window is drawn, in the page: it takes the pointer there alone, and the rest is the app's under it. */
  readonly parts: (drawn: readonly Part[]) => void
  /** Opens the window over the app in front, with the chat `from`. `asked`: as the shortcut does; else it
   *  takes no keys. */
  readonly open: (from: string | null, asked: boolean) => void
  /** Brings that app in front, where it still runs, and opens this window over it with the chat. */
  readonly bring: (app: SpotApp, from: string) => void
  /** The pointer is down on ground of the window's own: it goes with it until it is let go. */
  readonly drag: () => void
  /** The keys are the app's again. `opening`: the one it was; a later one stays. */
  readonly leave: (opening: number | null, how: SpotLeaves) => void
  /** Has Localix Code's window show that chat, null a new one, and this window go to its place there; `front`, that
   *  window comes in front for it. */
  readonly home: (session: string | null, folder: string, front: boolean) => void
  /** Shows where the system lets the app hear the microphone. */
  readonly allow: () => void
  /** Shows Localix Code's Settings at the languages that can be spoken. */
  readonly voices: () => void
  /** What went wrong and is not the person's to mend, for the log. */
  readonly warn: (text: string) => void
}
