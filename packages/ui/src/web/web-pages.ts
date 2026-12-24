/**
 * The in-app browser as the ui asks it of a platform (TERM-136): web pages shown inside the window
 * as documents of a work session. The ui owns everything a person sees around a page (its tab, its
 * bar, find, sizes, comments, the link's ask); the platform owns only the page itself, a native view
 * it lays over the rectangle the ui gives (`place`): a WebKit view on macOS, a WebView on Android.
 * Where a platform has none (a browser page, the editor) the host gives no `WebPages`, and a link
 * opens outside as before. One page per id, its life apart from its place: a page keeps loading
 * and an agent keeps working in it while its tab is not in front.
 *
 * A page is a stranger's: it reaches nothing of the app (no bridge, no shell, no store of the
 * app's), keeps its cookies apart from the person's own browser, and loads only http, https,
 * about and blob addresses. What the agent does in a page goes through the shared hands
 * (`packages/hands`), not through this.
 */
import type { ElementEvidence } from '@localix-code/contracts'

/** An opening in a page, where the ui draws and takes the presses itself: its place as the page's
 *  own is given, and its corners' radius. */
export interface PageCut {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly radius: number
}

/** How a page stands under what the ui has over it. */
export interface PageUnder {
  readonly cuts: readonly PageCut[]
  /** No press is the page's: a menu or a dialog waits for its answer. */
  readonly still: boolean
  /** Dimmed, as all else is under a dialog. */
  readonly dim: boolean
}

/** Where a page shows, in the page's CSS pixels, and how it stands under the ui where the platform
 *  can cut it (`WebPages.over`). Null hides the page: its tab is not in front, or something is drawn
 *  over it that a native view with no cuts would cover. */
export interface PagePlace extends Partial<PageUnder> {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** An element the person picked: its evidence as it was then, and the page it was on (its address,
 *  title and the load it was, `epoch`, so a page gone on to another document is told apart). */
export interface PickedElement {
  readonly element: ElementEvidence
  readonly url: string
  readonly title: string
  readonly epoch: string | null
}

/** What is shown of the person's comments in a page: each one's number on its element, found by its
 *  selector, and the element being written about. */
export interface PageMarks {
  readonly marks: readonly { readonly n: number; readonly selector: string }[]
  readonly on: string | null
}

/** Where the element written about stands: its selector, its box in the page's own viewport (null
 *  while it is not in the page) and that viewport's width, which says the scale it is drawn at. */
export interface PageStands {
  readonly on: string
  readonly box: Pick<PageCut, 'x' | 'y' | 'width' | 'height'> | null
  readonly width: number
}

/** What a platform gives that cuts a page where the ui stands over it (`PagePlace`, `cuts`). */
export interface PageOver {
  /** Hears where the element written about (`marks`, `on`) stands, as the page scrolls and
   *  changes; returns the way to stop. */
  readonly stands: (id: string, heard: (at: PageStands) => void) => () => void
}

/** A page's state as the platform tells it. */
export interface PageState {
  readonly url: string
  readonly title: string
  readonly loading: boolean
  readonly back: boolean
  readonly forward: boolean
  /** Why the page did not come, a sentence for the person (no server answered, no such host), the
   *  address kept for Reload; null when it did. */
  readonly failed: string | null
  /** The load the page shows, new at each navigation it commits (a reload too), so a chip taken
   *  on one load is told apart from the page gone on; null before the first, or where the
   *  platform does not tell. */
  readonly epoch: string | null
  /** The computer elsewhere whose own server this is, by its name: an address of the loopback that
   *  was opened through that computer. */
  readonly on?: string
  /** The file the address was, by its name, where that is why no page came. */
  readonly file?: string
  /** A file the page shown led to, which pages do not keep: offered until the page moves on. */
  readonly offer?: FileOffer
}

/** A file for the person's own browser: where it is, and its name (empty when nothing said). */
export interface FileOffer {
  readonly url: string
  readonly name: string
}

/** Where a page's own bar sends it. */
export type Going = 'back' | 'forward' | 'reload' | 'stop' | { readonly url: string }

/** Find in page: matches drawn over the text, the page's own document never changed. */
export interface Found {
  /** The match shown, from 1; 0 with none shown. */
  readonly at: number
  /** How many there are, counted up to a thousand. */
  readonly total: number
}

/** A step of find in page: a new query (the first match from the top), the match above (`back`)
 *  or below the one shown, or the end of the find, its marks cleared. */
export type FindAsk =
  | {
      readonly type: 'query'
      readonly text: string
      readonly matchCase: boolean
    }
  | { readonly type: 'step'; readonly back: boolean }
  | { readonly type: 'close' }

/** A width and height a page is laid out at, apart from its pane's. */
export interface PageSize {
  readonly width: number
  readonly height: number
}

export interface WebPages {
  /** Starts page `id` at `url`; a page already live changes nothing (`go` moves it). */
  readonly open: (id: string, url: string) => void
  /** Ends page `id`; its native view and what it holds go. */
  readonly close: (id: string) => void
  /** Lays page `id` over `place`, or hides it with null. `revision` grows with every change, a
   *  hiding too, so one that comes late is dropped. */
  readonly place: (id: string, place: PagePlace | null, revision: number) => void
  /** Back, forward, reload, stop loading, or a typed address. */
  readonly go: (id: string, where: Going) => void
  /** Hears page `id`'s state as it changes, the last told at once (nothing for a page not live,
   *  so a reader asks what a page is now by following and stopping); returns the way to stop. */
  readonly follow: (id: string, heard: (state: PageState) => void) => () => void
  /** A step of find in page `id`, answered with where it stands. */
  readonly find: (id: string, ask: FindAsk) => Promise<Found>
  /** Lays the page out at a size of its own (a phone's, a tablet's), or its pane's with null:
   *  layout alone, what the agent does there is the same. */
  readonly size: (id: string, size: PageSize | null) => void
  /** The person picks an element of page `id` to comment on: resolves with its evidence, taken as
   *  it was picked (`ElementEvidence`), and the page it was on; null when they gave up. */
  readonly pick: (id: string) => Promise<PickedElement | null>
  /** Shows the person's comments in page `id` by their numbers, and the element being written
   *  about, in the place of what was shown; they stay through the page's own changes and go with
   *  its document. */
  readonly marks: (id: string, marks: PageMarks) => void
  /** Lets go of the pick under way in page `id`, as given up: the next press there is the page's. */
  readonly unpick: (id: string) => void
  /** Brings the keys to the window from the page that was pressed, with the keyboard on the screen
   *  where there is one: a field of the ui took the caret. Absent where the caret does it. */
  readonly keys?: () => void
  /** The page is cut where the ui stands over it. Absent where the platform cannot: the page is
   *  hidden under a menu, and a note is at its foot. */
  readonly over?: PageOver
  /** The pages live now, by id, in the order they were opened: opened and not yet closed. */
  readonly live: () => readonly string[]
}
