/**
 * The extension's log, made safe to call at any time: VS Code disposes an output channel when the
 * extension's subscriptions go, which can come before the daemon's last lines arrive, and writing
 * to a closed channel throws "Channel has been closed". After `close` every write is dropped.
 */
import type { Log } from './daemon/daemon-process.ts'

interface Channel extends Log {
  show(preserveFocus: boolean): void
  dispose(): void
}

export class SafeLog implements Log {
  private open = true

  constructor(private readonly channel: Channel) {}

  debug(message: string): void {
    if (this.open) this.channel.debug(message)
  }

  info(message: string): void {
    if (this.open) this.channel.info(message)
  }

  warn(message: string): void {
    if (this.open) this.channel.warn(message)
  }

  error(message: string): void {
    if (this.open) this.channel.error(message)
  }

  show(): void {
    if (this.open) this.channel.show(true)
  }

  /** Closes the channel once; later writes are dropped. */
  close(): void {
    if (!this.open) return
    this.open = false
    this.channel.dispose()
  }
}

/** An error's message, for a log line. */
export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** A handler for a promise's failure that logs `what` with the error's message. */
export function logFailure(log: Log, what: string): (error: unknown) => void {
  return (error) => log.error(`${what}: ${describeError(error)}`)
}
