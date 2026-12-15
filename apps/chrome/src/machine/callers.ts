/**
 * The machine's browser's callers, kept apart: each program the daemon names as a caller
 * (`ai.localix/caller`, the calling connection) has tools of its own, so its tabs are its own and
 * no caller reaches the tabs another opened. One set of callers lives for one connection to
 * localixd (a caller's number means nothing to the next daemon run); past `most`, the caller used
 * longest ago is let go and its tools disposed (its tabs stay open in Chrome, no longer the
 * agent's to act in).
 */

/** A caller's tools, and how to let them go. */
export interface CallerTools<T> {
  readonly tools: T
  readonly dispose: () => void
}

/** A caller as the daemon names it, or `null` for a daemon that names none. */
export type Caller = number | null

/** The most callers kept at once. */
const MOST_CALLERS = 16

export class Callers<T> {
  private readonly kept = new Map<Caller, CallerTools<T>>()

  constructor(
    private readonly make: (caller: Caller) => CallerTools<T>,
    private readonly most: number = MOST_CALLERS,
  ) {}

  /** The tools of `caller`, made the first time it calls. */
  of(caller: Caller): T {
    const known = this.kept.get(caller)
    if (known !== undefined) {
      // Last used, last in the map's order.
      this.kept.delete(caller)
      this.kept.set(caller, known)
      return known.tools
    }
    const made = this.make(caller)
    this.kept.set(caller, made)
    for (const [oldest, tools] of this.kept) {
      if (this.kept.size <= this.most) break
      this.kept.delete(oldest)
      tools.dispose()
    }
    return made.tools
  }

  /** Lets every caller go: the connection ended. */
  dispose(): void {
    for (const tools of this.kept.values()) tools.dispose()
    this.kept.clear()
  }
}
