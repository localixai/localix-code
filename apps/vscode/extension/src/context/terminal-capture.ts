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
  private readonly ring = new TerminalRing()
  private readonly running = new WeakMap<vscode.TerminalShellExecution, Execution>()
  private readonly heard = new vscode.EventEmitter<string>()
  /** A terminal's output grew, or its command ended: the terminal's name. */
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
        const execution = this.running.get(event.execution)
        if (execution !== undefined) this.ring.end(execution, event.exitCode ?? null)
        this.heard.fire(event.terminal.name)
      }),
      vscode.window.onDidCloseTerminal((terminal) => this.ring.forget(terminal.name)),
      new vscode.Disposable(() => this.heard.dispose()),
    ]
  }

  /** The named terminal's last command and its output, or null when none was captured. */
  lastText(name: string): string | null {
    const execution = this.ring.last(name)
    return execution === null ? null : executionText(execution)
  }

  /** Whether this editor tells terminals' output at all. */
  get captures(): boolean {
    const events: ShellEvents = vscode.window
    return events.onDidStartTerminalShellExecution !== undefined
  }

  /** The named terminal's last command line, for the `@` list. */
  lastCommand(name: string): string | null {
    return this.ring.last(name)?.command ?? null
  }

  private started(event: vscode.TerminalShellExecutionStartEvent): void {
    const name = event.terminal.name
    const execution = this.ring.start(name, event.execution.commandLine.value)
    this.running.set(event.execution, execution)
    void this.read(name, execution, event.execution.read()).catch((error: unknown) =>
      this.log.debug(
        `reading ${name}'s output: ${error instanceof Error ? error.message : String(error)}`,
      ),
    )
  }

  private async read(
    name: string,
    execution: Execution,
    stream: AsyncIterable<string>,
  ): Promise<void> {
    for await (const chunk of stream) {
      this.ring.append(name, execution, chunk)
      this.heard.fire(name)
    }
  }
}
