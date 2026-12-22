/**
 * Chrome's debugger for the hands' tests: every command sent, what a test tells of the tab, and an
 * attach that is refused, or waits, when it says so.
 */
import type { Debug } from '../../src/hands/debug.ts'

type Heard = Parameters<Debug['listen']>[0]

export function fakeDebug(
  options: { readonly refuse?: string; readonly until?: () => Promise<void> } = {},
) {
  const sent: { readonly tab: number; readonly method: string; readonly params: unknown }[] = []
  const attached: number[] = []
  const detached: number[] = []
  /** The tabs another part of the extension let go of, unknown to the one that holds them. */
  const lost = new Set<number>()
  let heard: Heard | null = null
  const debug: Debug = {
    attach: async (tab) => {
      await options.until?.()
      if (options.refuse !== undefined) throw new Error(options.refuse)
      attached.push(tab)
    },
    detach: async (tab) => void detached.push(tab),
    send:
      (tab) =>
      async (method, ...params) => {
        if (lost.delete(tab)) throw new Error('Debugger is not attached to the tab with id: 3.')
        sent.push({ tab, method, params: params[0] })
        return {} as never
      },
    listen: (to) => {
      heard = to
    },
  }
  return {
    debug,
    sent,
    attached,
    detached,
    lost,
    /** The commands of `method`, by what they carried. */
    of: (method: string) => sent.filter((one) => one.method === method).map((one) => one.params),
    /** Chrome tells an event of `tab`. */
    tell: (tab: number, method: string, params: unknown = {}) => heard?.event(tab, method, params),
    /** The debugger leaves `tab`: by the person's Cancel, or the tab's end. */
    end: (tab: number, byPerson: boolean) => heard?.ended(tab, byPerson),
  }
}

/** The wait before a tab is let go, passed by the test's own word. */
export function fakeLinger() {
  let waiting: (() => void)[] = []
  return {
    linger: (work: () => void) => {
      waiting.push(work)
      return () => void (waiting = waiting.filter((one) => one !== work))
    },
    /** The wait is over for every tab that is idle. */
    pass: () => {
      for (const work of waiting.splice(0)) work()
    },
  }
}

/** Until `ready` holds, a turn of the event loop at a time. */
export async function until(ready: () => boolean): Promise<void> {
  for (let turn = 0; !ready(); turn++) {
    if (turn > 10_000) throw new Error('until: it never came')
    await Bun.sleep(0)
  }
}

/** What `work` failed with, or `no error`. */
export const failure = (work: Promise<unknown>): Promise<string> =>
  work.then(
    () => 'no error',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  )
