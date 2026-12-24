/**
 * When an updated localixd may take over, pure: a restart is wanted, and it happens only while no
 * turn runs (the status's running count is 0); with a turn running it waits for the status that
 * says it ended. A turn is never interrupted (S22).
 */
export class RestartGate {
  private running = 0
  private wanted = false
  private disposed = false

  constructor(private readonly restart: () => void) {}

  /** The status bar's latest count of running turns. */
  status(running: number): void {
    this.running = running
    this.fire()
  }

  /** How many turns run now, as the status last said. */
  runningNow(): number {
    return this.running
  }

  want(): void {
    if (this.disposed) return
    this.wanted = true
    this.fire()
  }

  /** Prevents any deferred restart from firing after deactivation. */
  dispose(): void {
    this.disposed = true
    this.wanted = false
  }

  private fire(): void {
    if (this.disposed || !this.wanted || this.running > 0) return
    this.wanted = false
    this.restart()
  }
}
