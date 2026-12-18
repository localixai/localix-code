/**
 * The deadline of the page's sockets at the relay, kept while one is open (the server's
 * `docs/SESSION.md`, `POST /auth/keep`; `docs/RELAY.md`, "A page's deadline"): every ticket and
 * every keep tells the moment the sockets end; one minute before the last one told, while a
 * socket to a machine is open, the session service is asked once to move it. One due moment at a
 * time, never a period (LS-EVT-1): no socket open at that moment, nothing is asked, and the next
 * ticket tells a new deadline. A socket that ends at or past the moment (its deadline passed with
 * no keep) says so (`lapsed`), so a connection waiting for a fresh admission goes again.
 */

/** How long before the deadline the keep is asked. */
const AHEAD_MS = 60_000

export interface KeepDeps {
  readonly now: () => number
  /** Runs `run` once at `at` (ms on `now`'s clock); returns how to call it off. */
  readonly at: (at: number, run: () => void) => () => void
  /** Asks the service to move the deadline: the new one, in unix seconds. */
  readonly keep: () => Promise<number>
  /** A socket ended once its deadline was due: a connection may go again with a new ticket. */
  readonly lapsed: () => void
}

export class Keeper {
  private open = 0
  /** The last deadline told, in unix seconds; null before any. */
  private deadline: number | null = null
  private cancel: () => void = () => undefined

  constructor(private readonly deps: KeepDeps) {}

  /** A deadline told by a ticket or a keep. One no later than the last is no news. */
  told(deadline: number): void {
    if (this.deadline !== null && deadline <= this.deadline) return
    this.deadline = deadline
    this.cancel()
    this.cancel = this.deps.at(this.due(), () => void this.keep())
  }

  /** A socket opened: kept open until the returned call, said once. Pass `'auth'` when the relay
   *  closed the socket for authentication expiry (so clock skew never blocks recovery), or
   *  `'quiet'` when the client itself tore down the host. */
  opened(): (how?: 'auth' | 'quiet') => void {
    this.open += 1
    let ended = false
    return (how) => {
      if (ended) return
      ended = true
      this.open = Math.max(0, this.open - 1)
      if (how === 'quiet') return
      if (how === 'auth' || (this.deadline !== null && this.deps.now() >= this.due())) {
        this.deps.lapsed()
      }
    }
  }

  /** Re-checks the deadline on page wake/resume in case the browser throttled the timer while
   *  backgrounded; extends the deadline immediately if overdue. */
  wake(): void {
    if (this.open > 0 && this.deadline !== null && this.deps.now() >= this.due()) {
      void this.keep()
    }
  }

  /** The session is over: nothing more is asked. */
  stop(): void {
    this.cancel()
    this.cancel = () => undefined
    this.deadline = null
  }

  private due(): number {
    return (this.deadline ?? 0) * 1000 - AHEAD_MS
  }

  private async keep(): Promise<void> {
    if (this.open === 0) return
    // Not answered, the sockets end at the deadline and the connections come back with a new
    // ticket; the session's end itself is heard by the asks (a 401).
    const deadline = await this.deps.keep().catch(() => null)
    if (deadline !== null) this.told(deadline)
  }
}
