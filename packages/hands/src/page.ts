/**
 * A page as the hands act in it: the port a host gives for each of its tabs, what an act asks of
 * it, and what a call answers before it is put into words.
 */
import type { ActOp, Control, Purpose } from './control.ts'
import type { Tree } from './program/tree.ts'
import type { Notice, PageText, PageView, ToolbarControl } from './reading.ts'

/** The probe's snapshot of a page, as far as reading and acting need. */
export interface Snapshot extends PageView {
  readonly epoch: string
  readonly elements: readonly Control[]
  /** A list there has more than was gone through, and only `all` tells it. */
  readonly cut?: boolean
}

/** What of a page a snapshot reads: the controls of the whole page and no outline, for the name
 *  `named` to be looked up among, with whatever else just says it; or all of the part `within` a
 *  ref; with neither, the page as it is in view. */
export interface SnapshotAsk {
  readonly named?: string
  readonly within?: string
  /** What is scrolled away in its lists too. */
  readonly all?: boolean
  /** What is to be done with the one that is named, and other names it may have been meant by, for a
   *  page that finds them sooner by that. */
  readonly op?: Purpose
  readonly also?: readonly string[]
}

/** What the probe does an act with: its op, the control's ref, the snapshot's epoch, the value (a
 *  drag's is where it lets go). */
export interface ProbeAct {
  readonly op: ActOp
  readonly ref: string
  readonly epoch: string
  readonly value?: string
  /** The person was asked about this act and said yes. */
  readonly asked?: boolean
  /** Another field of the same form is written right after: whoever can looks at them all once, with the last. */
  readonly more?: boolean
  /** What a field was called as it was read, where whoever acts can tell that another one stands there now. */
  readonly named?: string
}

/** What an act came to beyond being done. */
export interface Acted {
  /** For a choice in a dropdown the page drew itself: nothing is chosen yet, whether its options
   *  show, and whether it is typed into. */
  readonly drawn?: { readonly open: boolean; readonly typed: boolean }
  /** What stood at a place that was named by its point, where the page tells it. */
  readonly on?: string
  /** What the agent is to know of it, in a sentence: that the person was asked, what a slider came to. */
  readonly adds?: string
}

/** Where a pane stands after a scroll, in screens of it: how many are above, how many it holds; 0, a list that draws only
 *  what is near, of which nobody knows. */
export interface Stand {
  readonly moved: boolean
  readonly at: number
  readonly of: number
}

/** What a look for a text came to: in sight now, there but folded away, nowhere, or not yet when
 *  its time ran out. */
export interface Sought {
  readonly found: 'here' | 'folded' | 'none' | 'late'
  readonly screens: number
}

/** A place in the page: a control's ref in the snapshot of its epoch. */
interface Place {
  readonly ref?: string
  readonly epoch?: string
}

/** How a page's own dialog is answered while a call runs. */
export interface DialogAnswer {
  readonly accept: boolean
  /** What a prompt is given; null leaves what it offers. */
  readonly text: string | null
}

/** A page as `interact` drives it; each throws an `Error` the agent reads. */
export interface PagePort {
  readonly goto: (url: string) => Promise<void>
  readonly snapshot: (ask?: SnapshotAsk) => Promise<Snapshot>
  /** The act, the page's settling after it, and the load it started followed. */
  readonly act: (act: ProbeAct) => Promise<Acted>
  /** What the person is asked before the first act of this call, in the agent's words (null: nothing);
   *  absent where nobody is asked. `all`: what that is for, where it is more than the one thing done next. */
  readonly asks?: (words: string | null, all?: string) => void
  /** Absent where there is none (an app's window): `back` is then a control's name as any other. */
  readonly toolbar?: (control: ToolbarControl) => Promise<void>
  readonly scroll: (ask: { readonly to: string } & Place) => Promise<Stand>
  /** `soon`: so long, in ms, what was done before may still bring it. */
  readonly seek: (ask: { readonly text: string; readonly soon?: number } & Place) => Promise<Sought>
  /** `text` typed where the focus is, after what is there. */
  readonly type: (text: string) => Promise<void>
  /** How many of `keys` were pressed. */
  readonly keys: (keys: readonly string[], delayMs: number) => Promise<number>
  /** What the last text or keys came to beside, in a sentence, where the page tells it. */
  readonly came?: () => string | null
  /** Whether nothing has come yet of what was pressed last, where the page tells it: that may be on its way. */
  readonly idle?: () => boolean
  readonly waitFor: (text: string, mostMs: number) => Promise<{ shown: boolean; ms: number }>
  /** Until something in the page has changed, or for so long: false, nothing has; absent where a page does not tell. */
  readonly changed?: (mostMs: number) => Promise<boolean | void>
  readonly read: (offset: number, limit: number) => Promise<PageText>
  /** The page as things in one another, for a program: what is in view of it, with `all` what is scrolled away too, or all of the
   *  part `within` a ref; absent where nobody runs one. */
  readonly tree?: (ask: { readonly within?: string; readonly all?: boolean }) => Promise<Tree>
  /** The commands of the menu bar, each by its path; absent where there is none. */
  readonly commands?: () => Promise<readonly string[]>
  /** What the page told since it was last asked. */
  readonly told: () => readonly Notice[]
  /** How this call answers a dialog the page opens (null: it agrees to nothing); absent where
   *  the host leaves the page's dialogs to the person. */
  readonly dialog?: (answer: DialogAnswer | null) => void
}

/** A picture as a tool's answer carries it: base64 with no `data:` prefix, and its type. */
export interface Picture {
  readonly data: string
  readonly mimeType: string
}

/** Where a picture lies on the page's view: the view's point at its corner, and how many of the
 *  view's CSS pixels one of its own is; so that a place in it is one to press. */
export interface Lies {
  readonly x: number
  readonly y: number
  readonly scale: number
}

/** A call's answer before it is put into words. */
export interface Done {
  readonly report: string
  /** The page as it is now (an outline, or its changes); null when there is no page. */
  readonly state: string | null
  /** What it was to do or check did not hold: steps stop on it. */
  readonly missed: boolean
  /** The call is answered while what it began goes on: nothing is done with yet. */
  readonly goesOn?: true
  /** A picture of the page, base64 with its type (`screenshot`). */
  readonly shot?: Picture
}

/** A call's answer, and the epoch of the snapshot it showed (null when it showed none): the
 *  snapshot the refs the agent reads next were issued by. */
export interface Interacted extends Done {
  readonly epoch: string | null
  /** The page's whole text, when it was asked for: told after the outline, never as changes. */
  readonly text: string | null
}
