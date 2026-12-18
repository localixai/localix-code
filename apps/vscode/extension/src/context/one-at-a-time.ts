/**
 * Runs a read at most once at a time: asked again while it runs, it runs once more after, with
 * every ask in between folded into that one. Counting a repository's changes is a `git status`
 * of tens of milliseconds; a burst of change notices must not start one per notice.
 */
export class OneAtATime {
  private running = false
  private again = false
  private stopped = false

  /** `run` says its own failures (the watch logs them) and so never rejects. */
  constructor(private readonly run: () => Promise<void>) {}

  ask(): void {
    if (this.stopped) return
    if (this.running) {
      this.again = true
      return
    }
    this.running = true
    void this.run().finally(() => {
      this.running = false
      if (this.stopped || !this.again) return
      this.again = false
      this.ask()
    })
  }

  /** Prevents any queued follow-up run after disposal. */
  stop(): void {
    this.stopped = true
    this.again = false
  }
}
