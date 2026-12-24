/**
 * A time budget for a slow source of the `@` list: the work's value when it answers within
 * `ms`, else null (and `onLate` runs, to cancel it). One timeout per call, cleared when the work
 * settles; a failure of the work is the caller's, not swallowed.
 */

/** How long a slow source (a file search, a remote list) may take before its rows are left out. */
export const SLOW_BUDGET_MS = 1500

export interface Scheduler {
  set(run: () => void, ms: number): () => void
}

export const realScheduler: Scheduler = {
  set: (run, ms) => {
    const handle = setTimeout(run, ms)
    return () => clearTimeout(handle)
  },
}

export function withinBudget<T>(
  work: Promise<T>,
  ms: number,
  onLate: () => void,
  scheduler: Scheduler = realScheduler,
): Promise<{ readonly value: T } | null> {
  return new Promise((resolve, reject) => {
    const cancel = scheduler.set(() => {
      onLate()
      resolve(null)
    }, ms)
    work.then(
      (value) => {
        cancel()
        resolve({ value })
      },
      (error: unknown) => {
        cancel()
        reject(error instanceof Error ? error : new Error(String(error)))
      },
    )
  })
}
