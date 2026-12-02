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
