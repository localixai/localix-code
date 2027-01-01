/**
 * How far the shelf is open, by the pointer alone: it opens as the pointer rests on it and not as it goes past, tells the names once it stays
 * on a mark, and folds after a moment away, so that a hand may cross a gap. Folded just now under the pointer, it is not wanted back. Pure but for the timers it is given.
 */
import type { Stage } from './shelf-item.ts'

const COMES_MS = 120
const STAYS_MS = 260
const GOES_MS = 450
const LEFT_MS = 600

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
    private readonly wait: Later = later,
  ) {}

  /** The pointer is over it. */
  readonly comes = (): void => {
    this.stop()
    if (this.stage !== 'rest' || this.isLeft) return
    this.stop = this.wait(() => this.goes('marks'), COMES_MS)
  }

  /** The pointer is on one of the sessions, or the keys are. */
  readonly stays = (): void => {
    this.stop()
    if (this.stage === 'lines') return
    if (this.stage === 'rest') return this.comes()
    this.stop = this.wait(() => this.goes('lines'), STAYS_MS)
  }

  readonly leaves = (): void => {
    this.stop()
    this.stop = this.wait(() => this.goes('rest'), GOES_MS)
  }

  /** The keys came to it: all of it is there at once. */
  readonly opens = (): void => {
    this.stop()
    this.goes('lines')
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

  private goes(stage: Stage): void {
    if (stage === this.stage) return
    this.stage = stage
    this.shows(stage)
  }
}
