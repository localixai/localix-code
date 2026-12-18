/**
 * The one timer the core asks for (`timer` effect): a single due moment, replaced by the next
 * request and cleared by `null`. It fires once; it is never periodic (S9, LS-EVT-1).
 */

/** The longest delay a timer takes; a later moment fires early and the core asks again. */
const MAX_DELAY_MS = 2_147_483_647

export class DueTimer {
  private handle: ReturnType<typeof setTimeout> | null = null
  private disposed = false

  constructor(
    private readonly onDue: () => void,
    private readonly clock: () => number = Date.now,
  ) {}

  set(at: number | null): void {
    this.clear()
    if (this.disposed || at === null) return
    this.handle = setTimeout(
      () => {
        this.handle = null
        if (!this.disposed) this.onDue()
      },
      Math.min(MAX_DELAY_MS, Math.max(0, at - this.clock())),
    )
  }

  clear(): void {
    if (this.handle !== null) clearTimeout(this.handle)
    this.handle = null
  }

  /** Stops the timer permanently on deactivation so late callbacks cannot fire into the loop. */
  dispose(): void {
    this.disposed = true
    this.clear()
  }
}
