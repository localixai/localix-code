/**
 * Where a host writes what happened: four levels, plain text. Each host gives its own (an
 * output channel, the page's console); the runtime only writes into it.
 */
export interface Log {
  debug(message: string): void
  info(message: string): void
  warn(message: string): void
  error(message: string): void
}

/** An error's message, for a log line. */
export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** A handler for a promise's failure that logs `what` with the error's message. */
export function logFailure(log: Log, what: string): (error: unknown) => void {
  return (error) => log.error(`${what}: ${describeError(error)}`)
}
