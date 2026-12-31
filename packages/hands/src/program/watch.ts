/**
 * What a function of a program's works with: the app it is of (`Place`), and the run that called it, which hears of all that is done (`Watch`).
 */
import type { Known } from '../known.ts'
import type { PagePort, Picture } from '../page.ts'
import type { Look } from './going.ts'

/** The app a program works in, as its functions reach it. */
export interface Place {
  /** What it is called now. */
  readonly name: () => string
  readonly page: () => PagePort
  readonly known: () => Known
  readonly shoot: () => Promise<Picture>
}

/** What a program has tried in a window. */
interface Deed {
  readonly page: PagePort
  /** It was done. */
  readonly isDone: boolean
  /** The control it was done on; null, it was none. */
  readonly ref: string | null
  /** The person has said yes to it. */
  readonly isAgreed: boolean
}

/** What a run is told of what its program does. */
export interface Watch {
  /** Throws once nothing more may be begun. */
  readonly goesOn: () => void
  /** What is being done now, in a few words. */
  readonly does: (what: string) => void
  /** Something was tried. */
  readonly did: (deed: Deed) => Promise<void>
  /** What there is to know beside that something was done: another app has come in front by it, a field shows it its own way. */
  readonly adds: (words: string) => void
  /** A list there holds more than anybody goes through at once: what was asked for may not be all. */
  readonly cuts: () => void
  /** Before `page` is read: a press nothing has come of yet may still bring something. */
  readonly lands: (page: PagePort) => Promise<void>
  /** A control was taken for the words it was named by, though it is called otherwise. */
  readonly took: (words: string, control: string) => void
  /** A window was read whole, as the program was told it. */
  readonly looked: (look: Look) => void
  /** A picture that goes with the answer. */
  readonly pictured: (picture: Picture) => void
  /** So long a thing is waited for that is not there: what the program has done may still bring it. */
  readonly late: () => number
  /** So long a text is waited for before all of a window is gone through for it; 0, nothing was done that may bring it. */
  readonly soon: () => number
  /** Which run it is, and how much of it was done or tried: what was read by then is what stands there, by whichever function of the program's. */
  readonly stands: () => string
  /** The look of this program at that app in which it was told of that ref; null, in none: it is of what the agent knew before. */
  readonly epochOf: (app: string, ref: string) => string | null
  readonly now: () => number
  readonly rest: (ms: number) => Promise<unknown>
}
