/**
 * The terminals' last commands, captured from the editor's shell integration as they run: on a
 * command's start its output stream is read into the `TerminalRing`, on its end the exit code is
 * kept. The events are stable since 1.93, but a fork on the 1.96 engine may lack them, so they are
 * looked up before use; without them nothing is captured and a terminal chip says so.
 */
import * as vscode from 'vscode'

import type { Log } from '@localix-code/runtime'
import type { Execution } from './terminal-ring.ts'
import { executionText, TerminalRing } from './terminal-ring.ts'

/** The two events, as optional members: a fork may not have them. */
interface ShellEvents {
  readonly onDidStartTerminalShellExecution?: typeof vscode.window.onDidStartTerminalShellExecution
  readonly onDidEndTerminalShellExecution?: typeof vscode.window.onDidEndTerminalShellExecution
}

export class TerminalCapture {
  private readonly ring = new TerminalRing<vscode.Terminal>()
  private readonly running = new WeakMap<vscode.TerminalShellExecution, Execution>()
  private readonly closed = new WeakSet<vscode.Terminal>()
  private readonly heard = new vscode.EventEmitter<vscode.Terminal>()
  private disposed = false
  /** A terminal's output grew, or its command ended. */
  readonly onOutput = this.heard.event

  constructor(private readonly log: Log) {}

  /** Starts listening; empty when the editor has no shell integration events. */
  register(): vscode.Disposable[] {
    const events: ShellEvents = vscode.window
    const start = events.onDidStartTerminalShellExecution
    const end = events.onDidEndTerminalShellExecution
    if (start === undefined || end === undefined) {
      this.log.info('this editor has no shell integration events; terminal output is not captured')
      return []
    }
    return [
      start((event) => this.started(event)),
      end((event) => {
        if (this.disposed || this.closed.has(event.terminal)) return
        const execution = this.running.get(event.execution)
        if (execution !== undefined) this.ring.end(execution, event.exitCode ?? null)
        this.heard.fire(event.terminal)
      }),
      vscode.window.onDidCloseTerminal((terminal) => {
        this.closed.add(terminal)
        this.ring.forget(terminal)
      }),
      new vscode.Disposable(() => {
        this.disposed = true
        this.heard.dispose()
      }),
    ]
  }

  /** The terminal's last command and its output, or null when none was captured. */
  lastText(target: vscode.Terminal | string): string | null {
    const execution = this.lastFor(target)
    return execution === null ? null : executionText(execution)
  }

  /** Whether this editor tells terminals' output at all. */
  get captures(): boolean {
    const events: ShellEvents = vscode.window
    return events.onDidStartTerminalShellExecution !== undefined
  }

  /** The terminal's last command line, for the `@` list. */
  lastCommand(target: vscode.Terminal | string): string | null {
    return this.lastFor(target)?.command ?? null
  }

  private lastFor(target: vscode.Terminal | string): Execution | null {
    if (typeof target !== 'string') return this.ring.last(target)
    const active = vscode.window.activeTerminal
    if (active !== undefined && active.name === target) {
      const hit = this.ring.last(active)
      if (hit !== null) return hit
    }
    const matching = vscode.window.terminals.filter((terminal) => terminal.name === target)
    for (let index = matching.length - 1; index >= 0; index -= 1) {
      const terminal = matching[index]
      if (terminal === undefined) continue
      const hit = this.ring.last(terminal)
      if (hit !== null) return hit
    }
    return null
  }

  private started(event: vscode.TerminalShellExecutionStartEvent): void {
    if (this.disposed || this.closed.has(event.terminal)) return
    const { terminal } = event
    const execution = this.ring.start(terminal, event.execution.commandLine.value)
    this.running.set(event.execution, execution)
    void this.read(terminal, execution, event.execution.read()).catch((error: unknown) =>
      this.log.debug(
        `reading ${terminal.name}'s output: ${error instanceof Error ? error.message : String(error)}`,
      ),
    )
  }

  private async read(
    terminal: vscode.Terminal,
    execution: Execution,
    stream: AsyncIterable<string>,
  ): Promise<void> {
    for await (const chunk of stream) {
      if (this.disposed || this.closed.has(terminal)) return
      this.ring.append(terminal, execution, chunk)
      this.heard.fire(terminal)
    }
  }
}
