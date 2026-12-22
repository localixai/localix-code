/**
 * What the page asked of its native pages and waits to be told by an event that names the ask (a
 * find, a pick, a call of the hands, a picture). One count of asks numbers every kind a caller
 * makes, as the shell answers by the kind and the number; each ask is kept with its page and ends
 * with its answer, with the shell's refusal of its command, at its bound where it has one, or as
 * its page closes or is let go. The value it then fails with is made of the reason.
 */

/** The longest an ask waits, and what is said when it is over. */
interface Bound {
  readonly ms: number
  readonly late: string
}

/** Asks numbered by one count: each call makes one kind of them, `failed` its value of a reason. */
export function pageAsks() {
  let asks = 0
  return <T>(failed: (why: string) => T) => {
    const waiting = new Map<number, { readonly page: string; readonly end: (value: T) => void }>()
    return {
      wait: (page: string, start: (ask: number) => Promise<unknown>, bound?: Bound): Promise<T> =>
        new Promise<T>((done) => {
          asks += 1
          const ask = asks
          const end = (value: T) => {
            clearTimeout(timer)
            waiting.delete(ask)
            done(value)
          }
          const timer = bound && setTimeout(() => end(failed(bound.late)), bound.ms)
          waiting.set(ask, { page, end })
          start(ask).catch((error: unknown) =>
            end(failed(error instanceof Error ? error.message : String(error))),
          )
        }),
      answer: (ask: number, value: T) => waiting.get(ask)?.end(value),
      /** Ends every ask that waits on `page`. */
      stop: (page: string, why: string) => {
        for (const one of waiting.values()) if (one.page === page) one.end(failed(why))
      },
    }
  }
}
