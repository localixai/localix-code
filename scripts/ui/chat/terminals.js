//! The terminals the agent's commands ran in, as localixd tells them (`_ai.localix/session/terminal`
//! carrying ACP v2's `terminal_update` and `terminal_output_chunk`): each one's command, folder,
//! output so far and exit, by its id. A tool shows the terminal its content names; a page reads
//! one terminal at a time, so more output redraws that terminal's block alone, never the chat.

/** What a terminal's output is kept to: its last 256 KiB. */
const most = 256 * 1024

const decoder = new TextDecoder()

/** Base64 to text; a bad chunk is nothing rather than an error over the chat. */
function decoded(data) {
  if (typeof data !== 'string' || !data) return ''
  try {
    return decoder.decode(Uint8Array.from(atob(data), (char) => char.charCodeAt(0)))
  } catch {
    return ''
  }
}

const bounded = (text) => text.length > most ? text.slice(-most) : text

export function createTerminals() {
  const terminals = new Map()
  const listeners = new Set()
  const changed = () => { for (const listener of listeners) listener() }
  /** One update: `terminal_update` replaces what it names, `terminal_output_chunk` adds. */
  function keep(update) {
    const id = update?.terminalId
    if (typeof id !== 'string') return
    const prior = terminals.get(id) || { command: null, cwd: null, output: '', exit: null }
    const next = { ...prior }
    if (update.sessionUpdate === 'terminal_output_chunk') next.output = bounded(prior.output + decoded(update.data))
    else {
      if (typeof update.command === 'string') next.command = update.command
      if (typeof update.cwd === 'string') next.cwd = update.cwd
      if (update.output && 'data' in update.output) next.output = bounded(decoded(update.output.data))
      if (update.exitStatus) {
        next.exit = { code: update.exitStatus.exitCode ?? null, signal: update.exitStatus.signal ?? null }
      }
    }
    terminals.set(id, next)
    changed()
  }
  return {
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    /** The terminal `id`: `{ command, cwd, output, exit }`, or undefined while none was told. */
    get: (id) => terminals.get(id),
    clear() {
      terminals.clear()
      changed()
    },
    /** Whether a notification was a terminal's, kept if it was: ACP v1 has no update for one,
     *  so localixd tells it on its own. */
    heard(method, params) {
      if (method !== '_ai.localix/session/terminal') return false
      keep(params?.update)
      return true
    },
    apply: keep,
  }
}
