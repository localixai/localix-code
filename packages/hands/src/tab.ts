/** A tab as every way of acting in it knows one, and a picture of it. */
import type { Lies, Picture } from './page.ts'

/** A tab as the actions know it: its key, as the listing says it. */
export interface KeyedTab {
  readonly key: string
}

/** A picture of a tab, or of an element in it, and its size in pixels. */
export interface Shot {
  readonly picture: Picture
  readonly width: number
  readonly height: number
  /** Null for one that reaches past the view (the whole page). */
  readonly lies?: Lies | null
}
