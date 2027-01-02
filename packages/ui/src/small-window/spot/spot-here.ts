/**
 * Which chat of the project the window over other apps stands with: the one Localix Code has open,
 * until the person goes on with another one here, or begins one; and that until something else is opened
 * there. It is one and the same chat in both, so the two never say different ones for long: as the person comes
 * back to Localix Code, that goes to the one they were at here (`went`).
 */
import type { SpotNow } from './spot-port.ts'

/** How the window stands as they go. */
interface Leaves {
  /** The chat that is talked in; null, a new one. */
  readonly talk: string | null
  readonly written: boolean
  readonly asked: boolean
}

export class SpotHere {
  /** What Localix Code has open, by what it told last. */
  private told = ''
  private open: SpotNow | null = null
  /** Where the person went here; null, they are at Localix Code's. */
  private chosen: Partial<SpotNow> | null = null

  /** What is open, where the person is. */
  now(now: SpotNow): SpotNow {
    const told = JSON.stringify([now.session, now.folder])
    if (told !== this.told) this.chosen = null
    this.told = told
    this.open = now
    return { ...now, ...this.chosen }
  }

  /** The same, as far as it was told: what stands in `now` where nothing was. */
  at(now: SpotNow): SpotNow {
    return { ...now, ...this.open, ...this.chosen }
  }

  goes(to: Partial<SpotNow>): void {
    this.chosen = { ...this.chosen, ...to }
  }

  /** The chat Localix Code is to show as the person comes back to it: the one they talk in here, a new one with
   *  words in it, or the one they went to here before. Null, it shows what it has; `asked`, they pressed for that. */
  home({ talk, written, asked }: Leaves): Pick<SpotNow, 'session'> | null {
    if (talk !== null) return { session: talk }
    if (written) return { session: null }
    const went = this.chosen?.session ?? null
    if (went !== null) return { session: went }
    return asked ? this.open : null
  }
}
