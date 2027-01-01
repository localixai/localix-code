/**
 * How far the shelf is open, by the pointer alone: it opens as the pointer rests on it and not as it goes past, shows a card once it stays
 * on a mark, opens the chat itself once it stays longer, and folds after a moment away, so that a hand may cross a gap. Folded just now under the pointer, it is not wanted back. Pure but for the timers it is given.
 */
import type { Stage } from './shelf-item.ts'

const COMES_MS = 90
const STAYS_MS = 160
const GOES_MS = 450
/** So long on one card it is the chat itself they want. */
const DWELLS_MS = 620
const LEFT_MS = 600
/** So long it shows by itself what has come, unless the pointer comes to it meanwhile; a question, which an agent waits with, for longer. */
export const NEWS_MS = { said: 5000, asks: 14_000 } as const

type Later = (run: () => void, ms: number) => () => void

const later: Later = (run, ms) => {
  const timer = setTimeout(run, ms)
  return () => clearTimeout(timer)
}

export class ShelfStage {
  private stage: Stage = 'rest'
  private stop: () => void = () => undefined
  private isLeft = false

  constructor(
    private readonly shows: (stage: Stage) => void,
    private readonly dwells: () => void = () => undefined,
    private readonly wait: Later = later,
  ) {}

  /** Something has come that is for the person: it looks out with that, and goes back by itself. */
  readonly peeks = (what: keyof typeof NEWS_MS = 'said'): void => {
    this.stop()
    this.goes('card')
    this.stop = this.wait(() => this.goes('rest'), NEWS_MS[what])
  }

  /** The pointer is over it. */
  readonly comes = (): void => {
    this.stop()
    if (this.stage !== 'rest') return
    this.stop = this.wait(() => this.goes('marks'), this.isLeft ? LEFT_MS : COMES_MS)
  }

  /** The pointer is on one of the sessions, or the keys are. */
  readonly stays = (): void => {
    this.stop()
    if (this.stage === 'rest') return this.comes()
    if (this.stage === 'card') return this.waits()
    this.stop = this.wait(() => {
      this.goes('card')
      this.waits()
    }, STAYS_MS)
  }

  readonly leaves = (): void => {
    this.stop()
    this.stop = this.wait(() => this.goes('rest'), GOES_MS)
  }

  /** The keys came to it. Just put away they come by themselves: the system gives them to the first button there is. */
  readonly focused = (): void => (this.isLeft ? undefined : this.opens())

  /** All of it is there at once. */
  readonly opens = (): void => {
    this.stop()
    this.goes('card')
  }

  /** A session was opened from it, or Escape pressed. */
  readonly folds = (): void => {
    this.stop()
    this.goes('rest')
    this.isLeft = true
    this.wait(() => {
      this.isLeft = false
    }, LEFT_MS)
  }

  readonly ends = (): void => this.stop()

  private waits(): void {
    this.stop = this.wait(this.dwells, DWELLS_MS)
  }

  private goes(stage: Stage): void {
    if (stage === this.stage) return
    this.stage = stage
    this.shows(stage)
  }
}
