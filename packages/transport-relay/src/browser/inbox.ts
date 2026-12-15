/**
 * Where a machine's shell waits: the events its effects tell it, in order, or its one due moment,
 * whichever comes first. One timer at a time, for one known moment; nothing asks on a period.
 */

export class Inbox<E> {
  private readonly events: E[] = []
  private wake: (() => void) | null = null

  tell(event: E): void {
    this.events.push(event)
    this.wake?.()
  }

  /** The next event, or null once `due` (ms on the page's clock) passes with none. */
  async next(due: number | null): Promise<E | null> {
    for (;;) {
      const event = this.events.shift()
      if (event !== undefined) return event
      if (due !== null && performance.now() >= due) return null
      let timer: ReturnType<typeof setTimeout> | undefined
      await new Promise<void>((done) => {
        this.wake = done
        if (due !== null) timer = setTimeout(done, Math.max(0, due - performance.now()))
      })
      clearTimeout(timer)
      this.wake = null
    }
  }
}
