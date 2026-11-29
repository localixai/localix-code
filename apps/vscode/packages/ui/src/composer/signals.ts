/**
 * Hearing the host's signals by type: a component names the ones it wants in a table, and each
 * handler gets its own message, typed (LS-TYPE-3). Returns the function that stops listening.
 */
import type { Signal, UiHost } from '../host.tsx'

export type SignalHandlers = {
  readonly [K in Signal['type']]?: (signal: Extract<Signal, { type: K }>) => void
}

export function listenTo(host: UiHost, handlers: SignalHandlers): () => void {
  return host.listen((signal) => {
    const handler = handlers[signal.type] as ((signal: Signal) => void) | undefined
    handler?.(signal)
  })
}
