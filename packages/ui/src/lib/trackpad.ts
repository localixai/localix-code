/**
 * Two fingers pushing a trackpad (or one on a mouse's own surface), read as one finger's drag, with
 * no page in it: the page hears only wheel turns, and what it needs is where a push began and where
 * the fingers left it. The turns go on after that, since the system lets a push glide on by itself:
 * those are nobody's, or one swipe would turn two pages.
 *
 * Where the window tells when the fingers come down and lift (`data-trackpad`, docs/ui.md "What the
 * pages are told"), that is the push's beginning and end, and fingers that hold still hold what they
 * moved. Where nobody tells (a browser), a push ends as its turns only shrink, as a glide's do, or
 * stop coming; and the next one begins after a silence, or as the turns grow again.
 */

/** One turn of the wheel: how far a finger would have moved the page, and when. */
export interface Turn {
  readonly dx: number
  readonly dy: number
  /** Milliseconds, the event's own time: a busy page hears late, and must not take that for a rest. */
  readonly at: number
}

/** What the window says of the fingers; null where nobody tells. */
export type Told = 'down' | 'up' | null

/** What a turn is to the push: its first, one more, its end, or nobody's. */
export type Step = 'begin' | 'move' | 'end' | 'none'

/** No turn for this long, and the fingers are taken to have left the trackpad. */
export const SILENCE_MS = 90

/** This many turns, each smaller than the one before, are the system's glide. */
const SHRINKING = 5
/** A glide's turn this much bigger than the last, in its share and in pixels, is a new push. */
const GROWN = 1.5
const GROWN_PX = 4

const size = (turn: Turn): number => Math.hypot(turn.dx, turn.dy)

/** The pushes of one trackpad, a turn at a time. */
export class Pushes {
  #state: 'rest' | 'pushed' | 'spent' = 'rest'
  #last: Turn | null = null
  #shrinking = 0

  /** Whether the fingers are taken to be on the trackpad. */
  get pushed(): boolean {
    return this.#state === 'pushed'
  }

  /** What `turn` is, by what the window has `told` of the fingers. */
  read(turn: Turn, told: Told): Step {
    const last = this.#last
    this.#last = turn
    if (told === 'up') return this.#end()
    if (told === 'down') return this.#state === 'pushed' ? 'move' : this.#begin()
    if (last === null || turn.at - last.at > SILENCE_MS) return this.#begin()
    if (this.#state === 'spent') return this.#again(last, turn) ? this.#begin() : 'none'
    this.#shrinking = size(turn) < size(last) ? this.#shrinking + 1 : 0
    return this.#shrinking >= SHRINKING ? this.#end() : 'move'
  }

  /** The fingers lifted, as the window told it or as a silence says. */
  lift(): void {
    this.#end()
  }

  #begin(): Step {
    // A push that never ended in words (a silence nobody waited out) gives way to the next.
    this.#state = 'pushed'
    this.#shrinking = 0
    return 'begin'
  }

  #end(): Step {
    const was = this.#state
    this.#state = 'spent'
    return was === 'pushed' ? 'end' : 'none'
  }

  #again(last: Turn, turn: Turn): boolean {
    return size(turn) > size(last) * GROWN && size(turn) > size(last) + GROWN_PX
  }
}
