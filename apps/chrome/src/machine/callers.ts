/**
 * The machine's browser's callers, kept apart: each program the daemon names as a caller
 * (`ai.localix/caller`, the calling connection) has tools of its own, so its tabs are its own and
 * no caller reaches the tabs another opened. Several chats share one connection, so a caller is
 * kept apart again by the chat's scope the app adds to its request (`chrome-scope.ts` in the
 * contracts): each chat of one connection has tabs of its own. One set of callers lives for one connection to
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
  private readonly kept = new Map<string, CallerTools<T>>()

  constructor(
    private readonly make: (caller: Caller, scope: string | null) => CallerTools<T>,
    private readonly most: number = MOST_CALLERS,
  ) {}

  /** The tools of `caller` in `scope` (its chat), made the first time they are asked. */
  of(caller: Caller, scope: string | null = null): T {
    const key = JSON.stringify([caller, scope])
    const known = this.kept.get(key)
    if (known !== undefined) {
      // Last used, last in the map's order.
      this.kept.delete(key)
      this.kept.set(key, known)
      return known.tools
    }
    const made = this.make(caller, scope)
    this.kept.set(key, made)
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
