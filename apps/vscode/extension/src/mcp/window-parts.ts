/**
 * The pure half of this window's `window` tool: what the listing says of a terminal, and what a
 * terminal answers to what was typed into it, followed by its output's events and one timeout,
 * never by polling. What an agent's input reads as is the runtime's (`window/input.ts`), every
 * host's alike.
 */
import type { Execution } from '../context/terminal-ring.ts'
import type { Mark } from '../context/terminal-screen.ts'

/** What a terminal named `name` runs, or how the last command it ran ended, for the listing. */
export function ranText(name: string, last: Execution | null): string {
  if (last === null) return name
  const what = last.command === name ? name : `${name}, \`${last.command}\``
  const how = last.exit === null ? 'finished' : `exit code ${last.exit}`
  return `${what}: ${last.done ? how : 'running'}`
}

/** A terminal as an answer is followed in it. */
export interface Followed {
  /** Its last command, null when it ran none. */
  readonly last: () => Execution | null
  /** Calls `heard` on each change of it; the returned function stops it. */
  readonly listen: (heard: () => void) => () => void
  readonly after: (ms: number, done: () => void) => () => void
}

/** What came of what was typed. */
export interface Answered {
  /** The command that took it, and where in its output the answer begins: from its start when
   *  it began with what was typed. */
  readonly execution: Execution | null
  readonly since: Mark | undefined
  /** Whether the text waited for showed; true when none was. */
  readonly shown: boolean
}

/** What is waited for: the text, how long the answer is, and how long a command that was typed has
 *  to start (0 when none was: keys, a word for a running program). */
export interface Wait {
  readonly wanted: string | null
  readonly ms: number
  readonly starts: number
}

/**
 * Types by `type`, and follows what it sets off: a command that starts then, or, while a program
 * runs, what that program says from then on, never what an earlier command left on the screen.
 * Ends as its output shows `wanted`, as the command ends, or once `ms` pass; a command slow to
 * start (a shell just opened) has them from its start. The words of the command itself are not
 * its output: `sleep 9; echo ready` has not said "ready" yet.
 */
export function answerTo(
  terminal: Followed,
  type: () => void,
  { wanted, ms, starts }: Wait,
): Promise<Answered> {
  const before = terminal.last()
  const running = before !== null && !before.done
  const since = running ? before.screen.mark() : undefined
  /** The command that takes what is typed: the one that runs, else the first to start after it. */
  const taken = (): Execution | null => {
    if (running) return before
    const now = terminal.last()
    return now === before ? null : now
  }
  const showed = (): boolean => {
    const execution = taken()
    if (wanted === null || execution === null) return false
    return execution.screen.text(since).includes(wanted)
  }
  return new Promise((resolve) => {
    const stops: (() => void)[] = []
    let late = false
    const end = (): void => {
      for (const stop of stops.splice(0)) stop()
      resolve({ execution: taken(), since, shown: wanted === null || showed() })
    }
    const look = (): void => {
      if (showed() || taken()?.done === true) end()
      else if (late && taken() !== null) {
        late = false
        stops.push(terminal.after(ms, end))
      }
    }
    stops.push(
      terminal.listen(look),
      terminal.after(ms, () => {
        late = taken() === null && starts > ms
        if (!late) end()
      }),
      terminal.after(Math.max(ms, starts), () => {
        if (taken() === null) end()
      }),
    )
    type()
    look()
  })
}
