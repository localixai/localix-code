/**
 * What a host's shell gives the window over other apps (docs/ui.md "Over other apps"): where the
 * person is, what else that app shows, and a text put there; the agent and the session are the
 * page's own (`machine-window.ts`). What the shell's desk answers is parsed where it comes in
 * (`apps/web` `tauri-spot.ts`).
 */
import type { Idea } from './idea.ts'
import type { Spot } from './spot.ts'

/** Where the person is as they call the window, and the text a change is made to: what is
 *  selected, else all of the field; empty, there is none. */
export interface Look {
  readonly spot: Spot
  readonly text: string
  /** The system's own name for the window, the same one while that stands. */
  readonly window: string
  /** The app has not told of itself yet, and is known by its name alone: `again` answers once it has, and late once
   *  more where it never does. */
  readonly late?: boolean
}

/** The words round the place, also those scrolled out of sight. */
export interface Around {
  readonly before: string
  readonly after: string
  /** How the page begins, where that is not in `before`. */
  readonly page: string
}

/** A command of the app's own menu. */
export interface MenuCommand {
  readonly path: readonly string[]
  readonly keys: string
  readonly on: boolean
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

/** Why the shell has nothing to show: it may not read, the app is left alone, or says nothing. */
export const SPOT_REFUSALS = ['reads', 'closed', 'silent'] as const
export type SpotRefusal = (typeof SPOT_REFUSALS)[number]

export type SpotTold =
  | {
      readonly kind: 'opened'
      /** The shell's hold on that app and window, which every question of it names. */
      readonly desk: number
      /** The hold whose talk it is opened with (`bring`, `open`); null, whichever goes on. */
      readonly from: number | null
      /** The person asked for it, and it has the keys. */
      readonly asked: boolean
      readonly look: Look
      readonly now: SpotNow
    }
  /** The person clicked or typed in the app under the open window: they may have chosen something. */
  | { readonly kind: 'touched'; readonly desk: number }
  /** The pointer came to the folded window, or left it: the system tells its page of none where the
   *  window has no keys. */
  | { readonly kind: 'pointed'; readonly is: boolean }
  /** The key that calls the window is held down, or, held, was let go. */
  | { readonly kind: 'held'; readonly is: boolean }
  /** The person has come to Localix Code's own window. */
  | { readonly kind: 'home' }
  /** What is open changed: the next session is made ready for it. */
  | { readonly kind: 'now'; readonly now: SpotNow }
  | { readonly kind: 'refused'; readonly why: SpotRefusal }
  /** It was to open by itself, and cannot over this app. */
  | { readonly kind: 'unopened' }
  /** The person is done with the window: the shortcut again, or another app. */
  | { readonly kind: 'closed' }

export type SpotOpened = Extract<SpotTold, { kind: 'opened' }>

/** What is done about each thing that is told. */
export type SpotHears = {
  readonly [K in SpotTold['kind']]: (what: Extract<SpotTold, { kind: K }>) => void
}

/** In the place of what was read, behind it, or where the caret is by now. */
export type SpotHow = 'instead' | 'after' | 'here'

export type SpotPut =
  | { readonly kind: 'done' }
  /** Nothing there takes a text: it is on the clipboard. */
  | { readonly kind: 'nowhere' }
  /** Not put in: it is on the clipboard, and why. */
  | { readonly kind: 'copied'; readonly why: string }

/** What the system can be asked to let the app do: read other apps and act there, see their windows,
 *  hear the microphone. */
export type SpotLeave = keyof SpotLeaves | 'hears'

export interface SpotLeaves {
  readonly reads: boolean
  readonly sees: boolean
}

/** A picture of the app's window, or why there is none: no leave yet, the system asking for it just
 *  now, or nothing to see. */
export type SpotShot =
  | { readonly kind: 'shot'; readonly mime: string; readonly data: string }
  | { readonly kind: 'sees' }
  | { readonly kind: 'unseen' }

interface SpotSize {
  readonly width: number
  readonly height: number
  readonly keys: boolean
  /** The stack alone, only to be noticed: it stands over every app and never takes the keys. */
  readonly corner: boolean
  /** Nothing in that stack goes on or waits: over a full screen it is not wanted. */
  readonly quiet: boolean
}

/** What a person said, as the name of a control. */
export interface SaidName {
  /** The names it may have been, all that was said first and the likelier before the others. */
  readonly names: readonly string[]
  /** It was a question: a control may be called by one, but words round a name ask for nothing then. */
  readonly asks: boolean
}

export interface SpotPort {
  /** Hears what the shell tells, until the returned call. */
  readonly hear: (heard: (told: SpotTold) => void) => () => void
  /** Looks again where the person is in that window; null: they went to another app, or, but for
   *  `any`, there is neither a text there nor anything chosen. */
  readonly again: (desk: number, any: boolean) => Promise<Look | null>
  readonly around: (desk: number) => Promise<Around>
  /** The picture of that window's app, as an address a page can show. */
  readonly icon: (desk: number) => Promise<string>
  readonly commands: (desk: number) => Promise<readonly MenuCommand[]>
  /** Does that command of the menu, as if it was picked there. It fails with words for the person. */
  readonly choose: (desk: number, path: readonly string[]) => Promise<void>
  /** The names of what the project has, what is written for people first; no file is opened. */
  readonly files: (project: string) => Promise<readonly string[]>
  readonly shot: (desk: number) => Promise<SpotShot>
  readonly put: (desk: number, text: string, how: SpotHow) => Promise<SpotPut>
  /** Shows the window at the size its page is drawn; `keys`, it takes the keyboard. */
  readonly size: (size: SpotSize) => void
  /** Opens the window over the app in front, with the talk `from` is of. `asked`: as the shortcut does; else it
   *  takes no keys, and where the app is left alone nothing is told. */
  readonly open: (from: number | null, asked: boolean) => void
  /** Presses the one control in the window that is called as it was said, and answers its name as it is written there; null,
   *  there is none, or not one alone; it fails where that is not known, or it could not be pressed. Absent, nothing is pressed so. */
  readonly press?: (desk: number, app: Spot['app'], said: SaidName) => Promise<string | null>
  /** Opens an app by its name, beside this window or, `quiet`, behind all, and holds its window. It
   *  fails with words for the agent. */
  readonly go: (
    app: string,
    quiet: boolean,
  ) => Promise<{ readonly desk: number; readonly look: Look }>
  /** What is worked in on that hold now: an act there may have brought another app in front. */
  readonly where: (desk: number) => Promise<Look>
  /** The pointer is down on ground of the window's own: it goes with it until it is let go. */
  readonly drag: () => void
  /** The keys are the app's again, and the window out of sight; `stays`: it is drawn folded in its
   *  place at once. `desk`: what it was open over; one opened over another meanwhile stays. */
  readonly leave: (desk: number | null, stays: boolean) => void
  /** Nothing more is asked of that app and window. */
  readonly release: (desk: number) => void
  /** The app the window has opened over by its name does not answer: the shell has the window say so. */
  readonly silent: (desk: number) => void
  /** Brings that window in front; the shell then opens this one over it. */
  readonly bring: (desk: number) => void
  /** Has Localix Code's window show that chat, null a new one, and this window go to its place there; `front`, that
   *  window comes in front for it. */
  readonly home: (session: string | null, folder: string, front: boolean) => void
  readonly allow: (what: SpotLeave) => void
  /** Shows Localix Code's Settings at the languages that can be spoken. */
  readonly voices: () => void
  /** Keeps an idea for the project; its file, and that it was kept before. */
  readonly keep: (
    project: string,
    idea: Idea,
    from: string,
  ) => Promise<{ readonly file: string; readonly again: boolean }>
  readonly unkeep: (file: string) => void
  /** What went wrong and is not the person's to mend, for the log. */
  readonly warn: (text: string) => void
}
