/**
 * The last commands each terminal ran, with their output, pure: kept from the editor's shell
 * integration as they stream, a few per terminal and bounded in bytes (the oldest go first, and
 * a single long output keeps its tail), so a terminal chip can be read at send. Keyed by the
 * terminal's name, which is what a chip names. An output is what it left on the screen
 * (`terminal-screen.ts`).
 */
import type { Mark } from './terminal-screen.ts'
import { TerminalScreen } from './terminal-screen.ts'

const MAX_EXECUTIONS = 4
const MAX_TERMINAL_BYTES = 64 * 1024

export interface Execution {
  readonly command: string
  /** What it has written. */
  readonly screen: TerminalScreen
  /** Null while it runs, or when the shell did not say. */
  exit: number | null
  done: boolean
}

const size = (execution: Execution): number => execution.command.length + execution.screen.size

export class TerminalRing<K = string> {
  private readonly byTerminal = new Map<K, Execution[]>()

  constructor(
    private readonly maxExecutions: number = MAX_EXECUTIONS,
    private readonly maxBytes: number = MAX_TERMINAL_BYTES,
  ) {}

  /** A command started in `terminal`; returns its record, to append to and end. */
  start(terminal: K, command: string): Execution {
    const list = this.byTerminal.get(terminal) ?? []
    const line = command.trim()
    const screen = new TerminalScreen(Math.max(0, this.maxBytes - line.length))
    const execution: Execution = { command: line, screen, exit: null, done: false }
    list.push(execution)
    while (list.length > this.maxExecutions) list.shift()
    this.byTerminal.set(terminal, list)
    return execution
  }

  append(terminal: K, execution: Execution, chunk: string): void {
    execution.screen.write(chunk)
    const list = this.byTerminal.get(terminal) ?? []
    let total = list.reduce((sum, one) => sum + size(one), 0)
    while (total > this.maxBytes && list.length > 1) {
      const oldest = list.shift()
      total -= oldest === undefined ? 0 : size(oldest)
    }
  }

  end(execution: Execution, exit: number | null): void {
    execution.exit = exit
    execution.done = true
  }

  /** The most recent command of `terminal`, or null when none was captured. */
  last(terminal: K): Execution | null {
    return this.byTerminal.get(terminal)?.at(-1) ?? null
  }

  forget(terminal: K): void {
    this.byTerminal.delete(terminal)
  }
}

/** One execution as the agent reads it: the command line, its output (from `since` on, when only
 *  what a running program said since is asked), how it ended. */
export function executionText(execution: Execution, since?: Mark): string {
  const status = execution.done
    ? execution.exit === null
      ? '(finished)'
      : `(exit code ${execution.exit})`
    : '(still running)'
  const output = execution.screen.text(since).trimEnd()
  return [`$ ${execution.command}`, ...(output.length > 0 ? [output] : []), status].join('\n')
}
