/**
 * The last commands each terminal ran, with their output, pure: kept from the editor's shell
 * integration as they stream, a few per terminal and bounded in bytes (the oldest go first, and
 * a single long output keeps its tail), so a terminal chip can be read at send. Keyed by the
 * terminal's name, which is what a chip names.
 */

const MAX_EXECUTIONS = 4
const MAX_TERMINAL_BYTES = 64 * 1024

export interface Execution {
  readonly command: string
  output: string
  /** Null while it runs, or when the shell did not say. */
  exit: number | null
  done: boolean
}

/** Escape sequences a terminal draws with (colors, cursor moves, titles), dropped from text. */
const ANSI =
  // oxlint-disable-next-line no-control-regex -- terminal escape sequences are control characters
  /\u001B\][^\u0007\u001B]*(?:\u0007|\u001B\\)|\u001B\[[0-?]*[ -/]*[@-~]|\u001B[@-Z\\-_]|\r(?!\n)/g

export function stripAnsi(text: string): string {
  return text.replaceAll(ANSI, '')
}

function size(execution: Execution): number {
  return execution.command.length + execution.output.length
}

export class TerminalRing {
  private readonly byTerminal = new Map<string, Execution[]>()

  constructor(
    private readonly maxExecutions: number = MAX_EXECUTIONS,
    private readonly maxBytes: number = MAX_TERMINAL_BYTES,
  ) {}

  /** A command started in `terminal`; returns its record, to append to and end. */
  start(terminal: string, command: string): Execution {
    const list = this.byTerminal.get(terminal) ?? []
    const execution: Execution = { command: command.trim(), output: '', exit: null, done: false }
    list.push(execution)
    while (list.length > this.maxExecutions) list.shift()
    this.byTerminal.set(terminal, list)
    return execution
  }

  append(terminal: string, execution: Execution, chunk: string): void {
    execution.output += stripAnsi(chunk)
    this.trim(terminal)
  }

  end(execution: Execution, exit: number | null): void {
    execution.exit = exit
    execution.done = true
  }

  /** The most recent command of `terminal`, or null when none was captured. */
  last(terminal: string): Execution | null {
    return this.byTerminal.get(terminal)?.at(-1) ?? null
  }

  forget(terminal: string): void {
    this.byTerminal.delete(terminal)
  }

  private trim(terminal: string): void {
    const list = this.byTerminal.get(terminal)
    if (list === undefined) return
    let total = list.reduce((sum, execution) => sum + size(execution), 0)
    while (total > this.maxBytes && list.length > 1) {
      const oldest = list.shift()
      total -= oldest === undefined ? 0 : size(oldest)
    }
    const only = list[0]
    if (only !== undefined && total > this.maxBytes) {
      only.output = only.output.slice(
        only.output.length - Math.max(0, this.maxBytes - only.command.length),
      )
    }
  }
}

/** One execution as the agent reads it: the command line, its output, how it ended. */
export function executionText(execution: Execution): string {
  const status = execution.done
    ? execution.exit === null
      ? '(finished)'
      : `(exit code ${execution.exit})`
    : '(still running)'
  // A terminal ends its lines with a carriage return too; the agent reads plain line breaks.
  const output = execution.output.replaceAll(/\r+\n/g, '\n').trimEnd()
  return [`$ ${execution.command}`, ...(output.length > 0 ? [output] : []), status].join('\n')
}
