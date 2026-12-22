/**
 * The page's side of the host's signals: who listens, and the signals that last. The focused
 * editor, what the chat sits beside (`sight`), the file icon theme, the
 * host's tips, the files on their way into a draft and the daemon's setup step are kept, so a composer or a page that mounts after the host said them
 * hears them the moment it starts listening.
 */
import type {
  ActiveEditor,
  Attaching,
  ContextRef,
  FileIconTheme,
  HostTip,
} from '@localix-code/contracts'
import type { Signal } from '../host.tsx'

export interface Signals {
  readonly send: (signal: Signal) => void
  readonly listen: (listener: (signal: Signal) => void) => () => void
}

export function createSignals(): Signals {
  const listeners = new Set<(signal: Signal) => void>()
  let editor: ActiveEditor | null = null
  let sight: ContextRef | null = null
  let theme: FileIconTheme | null = null
  let tips: readonly HostTip[] = []
  let files: readonly Attaching[] = []
  let step: string | null = null
  return {
    send: (signal) => {
      if ('editor' in signal) editor = signal.editor
      if ('sight' in signal) sight = signal.sight
      if ('theme' in signal) theme = signal.theme
      if ('tips' in signal) tips = signal.tips
      if ('files' in signal) files = signal.files
      if ('step' in signal) step = signal.step
      for (const listener of listeners) listener(signal)
    },
    listen: (listener) => {
      listeners.add(listener)
      listener({ type: 'editor', editor })
      listener({ type: 'sight', sight })
      listener({ type: 'icons', theme })
      listener({ type: 'tips', tips })
      listener({ type: 'attaching', files })
      listener({ type: 'setup', step })
      return () => listeners.delete(listener)
    },
  }
}
