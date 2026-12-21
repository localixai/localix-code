/**
 * The connection a host's request waits for while the link is between two: a phone back from the
 * background, a relay's stream made again. A file opened, a folder listed or a status read in that
 * moment is asked once the connection is made, rather than failing at once with words the person
 * can do nothing about; one that does not come within `limit` fails as it would have, and so does
 * every one waiting when the daemon refuses the link.
 */

interface Waiter<T> {
  readonly made: (value: T) => void
  readonly failed: (error: Error) => void
}

export class Arrival<T> {
  private readonly waiters = new Set<Waiter<T>>()

  /** What arrives next, or `gone` after `limit` ms (a timer for one known due moment). */
  wait(limit: number, gone: () => Error): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters.delete(waiter)
        reject(gone())
      }, limit)
      const waiter: Waiter<T> = {
        made: (value) => {
          clearTimeout(timer)
          resolve(value)
        },
        failed: (error) => {
          clearTimeout(timer)
          reject(error)
        },
      }
      this.waiters.add(waiter)
    })
  }

  /** The connection is made: every request waiting goes out on it. */
  arrive(value: T): void {
    const now = [...this.waiters]
    this.waiters.clear()
    for (const waiter of now) waiter.made(value)
  }

  /** The connection was refused: every request waiting fails with why. */
  fail(error: Error): void {
    const now = [...this.waiters]
    this.waiters.clear()
    for (const waiter of now) waiter.failed(error)
  }
}
