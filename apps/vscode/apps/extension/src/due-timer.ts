/**
 * The one timer the core asks for (`timer` effect): a single due moment, replaced by the next
 * request and cleared by `null`. It fires once; it is never periodic (S9, LS-EVT-1).
 */

/** The longest delay a timer takes; a later moment fires early and the core asks again. */
const MAX_DELAY_MS = 2_147_483_647

export class DueTimer {
  private handle: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly onDue: () => void,
    private readonly clock: () => number = Date.now,
  ) {}

  set(at: number | null): void {
    this.clear()
    if (at === null) return
    this.handle = setTimeout(
      () => {
        this.handle = null
        this.onDue()
      },
      Math.min(MAX_DELAY_MS, Math.max(0, at - this.clock())),
    )
  }

  clear(): void {
    if (this.handle !== null) clearTimeout(this.handle)
    this.handle = null
  }
}
