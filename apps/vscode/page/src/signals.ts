/**
 * The page's side of the host's signals: who listens, and the three signals that last. The focused
 * editor, the file icon theme and the daemon's setup step are kept, so a composer or a page that mounts after the host
 * said them hears them the moment it starts listening.
 */
import type { ActiveEditor, FileIconTheme } from '@localix-code/contracts'
import type { Signal } from '@localix-code/ui'

export interface Signals {
  readonly send: (signal: Signal) => void
  readonly listen: (listener: (signal: Signal) => void) => () => void
}

export function createSignals(): Signals {
  const listeners = new Set<(signal: Signal) => void>()
  let editor: ActiveEditor | null = null
  let theme: FileIconTheme | null = null
  let step: string | null = null
  return {
    send: (signal) => {
      if ('editor' in signal) editor = signal.editor
      if ('theme' in signal) theme = signal.theme
      if ('step' in signal) step = signal.step
      for (const listener of listeners) listener(signal)
    },
    listen: (listener) => {
      listeners.add(listener)
      listener({ type: 'editor', editor })
      listener({ type: 'icons', theme })
      listener({ type: 'setup', step })
      return () => listeners.delete(listener)
    },
  }
}
