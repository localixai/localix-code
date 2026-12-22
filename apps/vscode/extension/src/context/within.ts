/** One wait for something that may take longer than it is worth, with no editor. */

/** What `work` gives within `ms`; null when it takes longer, or fails. */
export function within<T>(work: PromiseLike<T>, ms: number): Promise<T | null> {
  return new Promise((done) => {
    const end = (what: T | null): void => {
      clearTimeout(timer)
      done(what)
    }
    const timer = setTimeout(() => end(null), Math.max(0, ms))
    work.then(end, () => end(null))
  })
}
