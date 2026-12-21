/**
 * Waits on a page's view of a machine, met on the op that makes them true, for the rig's timings
 * (TERM-118 E6.5): a measure taken inside the page, so no test's polling is in it. A wait is one of
 * a few named conditions over the view; it resolves with the moment it was met, in ms on the
 * wall clock at the page's resolution (`performance.timeOrigin + performance.now()`), so moments
 * of two pages of one browser compare.
 */
import type { ViewState } from '@localix-code/contracts'
import { MAIN_PANE, shownIn } from '@localix-code/contracts'

export const now = (): number => performance.timeOrigin + performance.now()

const screenText = (view: ViewState): string =>
  (shownIn(view.terminals, MAIN_PANE)?.screen.lines ?? [])
    .map((row) => row.map((span) => span.text).join(''))
    .join('\n')

const titled = (view: ViewState, title: string): boolean =>
  Object.values(view.tasks.byId).some((task) => task.title === title)

/** What a wait can wait for, by name, over the view and the word it is given. */
const CONDITIONS = {
  /** A task with this title is held. */
  taskTitle: (view: ViewState, word: string) => titled(view, word),
  /** The terminal shown says this, or no longer does. */
  screenHas: (view: ViewState, word: string) => screenText(view).includes(word),
  screenLacks: (view: ViewState, word: string) => !screenText(view).includes(word),
  /**
   * Back and caught up: ready, every task list read again, the terminal running again; `word` is a
   * task's title and what the terminal says, apart by a newline, each held.
   */
  recovered: (view: ViewState, word: string) => {
    const [title = '', said = ''] = word.split('\n')
    return (
      view.connection.phase === 'ready' &&
      view.tasks.status.listings.every((listing) => listing.phase === 'ready') &&
      titled(view, title) &&
      shownIn(view.terminals, MAIN_PANE)?.state.at === 'running' &&
      screenText(view).includes(said)
    )
  },
} as const

export type Condition = keyof typeof CONDITIONS

interface Waiter {
  readonly check: (view: ViewState) => boolean
  readonly met: (at: number) => void
}

/** The waits of one machine's view: armed, and tried after every batch of ops. */
export class Waiters {
  private readonly armed = new Set<Waiter>()

  /**
   * Resolves with the moment `condition` holds of `word`: at once when it holds already; rejects
   * when it has not within `within` ms.
   */
  wait(view: ViewState, condition: Condition, word: string, within = 15_000): Promise<number> {
    const check = (seen: ViewState) => CONDITIONS[condition](seen, word)
    if (check(view)) return Promise.resolve(now())
    return new Promise((met, failed) => {
      const waiter: Waiter = {
        check,
        met: (at) => {
          clearTimeout(late)
          met(at)
        },
      }
      const late = setTimeout(() => {
        this.armed.delete(waiter)
        failed(new Error(`${condition} of ${JSON.stringify(word)} not met within ${within} ms`))
      }, within)
      this.armed.add(waiter)
    })
  }

  /** The view after a batch: each wait it meets resolves, at this moment. */
  tried(view: ViewState): void {
    if (this.armed.size === 0) return
    const at = now()
    for (const waiter of this.armed) {
      if (!waiter.check(view)) continue
      this.armed.delete(waiter)
      waiter.met(at)
    }
  }
}
