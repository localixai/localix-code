/**
 * What a host's shell gives Localix Code's own window for Localix Wing, the window over other apps
 * (docs/ui.md "Localix Wing"): the same app's second window, which goes on with the chat that is open
 * here. This one turns it on and off, tells it what is open, and says where in it the chat stands, so the one
 * comes out of the other and goes back into it. What Wing's own page asks of its shell is
 * `spot/spot-port.ts`. A host that has no such window gives none, and nothing of it shows.
 */
import type { SessionId } from '@localix-code/contracts'

import type { SpotNow } from '../spot/spot-port.ts'

/** What is open in the window: the chat, its own folder and agent; nulls where there is none, or it is
 *  another computer's. */
export type WingNow = Omit<SpotNow, 'folder'>

/** What the system can be asked to let the app do: read other apps, see their windows, hear the microphone. */
export type SpotLeave = keyof SpotLeaves | 'hears'

export interface SpotLeaves {
  readonly reads: boolean
  readonly sees: boolean
}

/** A place in this window, in its own pixels. */
export interface WingPlace {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** What this window hears of Wing. */
export type WingTold =
  /** What the system lets the app do has changed. */
  | { readonly kind: 'there'; readonly there: SpotLeaves }
  /** The person comes back from Wing with that chat, null a new one: it is shown here, and `lands` says where. */
  | { readonly kind: 'home'; readonly session: SessionId | null; readonly folder: string }
  /** They pressed Wing's key here: the chat goes into Wing, over the app they were in before. */
  | { readonly kind: 'folds' }

/** What is done about each thing that is told. */
export type WingHears = {
  readonly [K in WingTold['kind']]?: (what: Extract<WingTold, { kind: K }>) => void
}

/** Hears by the kind of what is told, that of the rest being another's. */
export const hearsWing =
  (hears: WingHears) =>
  (told: WingTold): void =>
    (hears[told.kind] as ((told: WingTold) => void) | undefined)?.(told)

export interface WingPort {
  /** Null where this app has no Wing in it. */
  readonly there: () => Promise<SpotLeaves | null>
  /** Hears what is told of it, until the returned call. */
  readonly hear: (heard: (told: WingTold) => void) => () => void
  /** The person's switch: its window is made, or gone. */
  readonly on: (on: boolean) => void
  /** Whether its shortcuts work over an app in full screen. */
  readonly full: (on: boolean) => void
  /** Opens it over the app the person was in before this one. */
  readonly open: () => void
  /** The chat stands there: Wing's window comes out of that place as it is shown next. */
  readonly from: (at: WingPlace) => void
  /** Wing's window goes into that place, and is gone; null, it goes where it is. */
  readonly lands: (at: WingPlace | null) => void
  /** Has it look again what the system lets it do; `hear` tells. */
  readonly look: () => void
  /** Has the system ask the person for what Wing needs, or show where the microphone is allowed. */
  readonly allow: (what: SpotLeave) => void
  /** Whether the system lets the app hear the microphone: it asks the person the first time, and this waits for their word. True
   *  where the shell cannot say. */
  readonly mayHear: () => Promise<boolean>
  readonly now: (now: WingNow) => void
}
