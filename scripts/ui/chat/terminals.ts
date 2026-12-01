//! The terminals the agent's commands ran in, as ACP v2 tells them in `session/update`
//! (`terminal_update`, `terminal_output_chunk`): each one's command, folder, output so far and
//! exit, by its id. A tool shows the terminal its content names; a page reads one terminal at a
//! time, so more output redraws that terminal's block alone, never the chat.
import type { TerminalOutputChunk, TerminalUpdate } from '@localix-ai/localixd-sdk'

/** What a terminal's output is kept to: its last 256 KiB. */
const most = 256 * 1024

const decoder = new TextDecoder()

/** Base64 to text; a bad chunk is nothing rather than an error over the chat. */
function decoded(data: unknown): string {
  if (typeof data !== 'string' || !data) return ''
  try {
    return decoder.decode(Uint8Array.from(atob(data), (char) => char.charCodeAt(0)))
  } catch {
    return ''
  }
}

const bounded = (text: string) => (text.length > most ? text.slice(-most) : text)

/** A terminal as the chat shows it. */
export interface Terminal {
  readonly command: string | null
  readonly cwd: string | null
  readonly output: string
  readonly exit: { readonly code: number | null; readonly signal: string | null } | null
}

/** One terminal update, as the session's update names its kind. */
export type TerminalSaid =
  | (TerminalUpdate & { readonly sessionUpdate: 'terminal_update' })
  | (TerminalOutputChunk & { readonly sessionUpdate: 'terminal_output_chunk' })

export function createTerminals() {
  const terminals = new Map<string, Terminal>()
  const listeners = new Set<() => void>()
  const changed = () => {
    for (const listener of listeners) listener()
  }
  /** One update: `terminal_update` replaces what it names, `terminal_output_chunk` adds. */
  function apply(update: TerminalSaid) {
    const id = update?.terminalId
    if (typeof id !== 'string') return
    const prior = terminals.get(id) || { command: null, cwd: null, output: '', exit: null }
    let next: Terminal = { ...prior }
    if (update.sessionUpdate === 'terminal_output_chunk') {
      next = { ...next, output: bounded(prior.output + decoded(update.data)) }
    } else {
      if (typeof update.command === 'string') next = { ...next, command: update.command }
      if (typeof update.cwd === 'string') next = { ...next, cwd: update.cwd }
      if (update.output) next = { ...next, output: bounded(decoded(update.output.data)) }
      if (update.exitStatus) {
        next = { ...next, exit: { code: update.exitStatus.exitCode ?? null, signal: update.exitStatus.signal ?? null } }
      }
    }
    terminals.set(id, next)
    changed()
  }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    /** The terminal `id`, or undefined while none was told. */
    get: (id: string): Terminal | undefined => terminals.get(id),
    clear() {
      terminals.clear()
      changed()
    },
    apply,
  }
}

export type Terminals = ReturnType<typeof createTerminals>
