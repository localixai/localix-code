/**
 * What an agent does through the `window` tool in VS Code, by action: `open` a file in an editor
 * (at a line) or a terminal (with its program), `interact` (type into a terminal, show a file at
 * a line), `screenshot` (a tab read as text: a file's, a terminal's last command and output) and
 * `close`. A terminal's output is what the editor's shell integration captured, of the command
 * that was typed and no earlier one; an editor without it says so instead of guessing. What the
 * person has not saved is said, and never closed.
 */
import * as vscode from 'vscode'

import type { WindowAct } from '@localix-code/runtime'
import { lineOf, MOST_INPUT, textOf, typed, waitOf } from '@localix-code/runtime'
import { caughtUp } from '../context/caught-up.ts'
import type { TerminalCapture } from '../context/terminal-capture.ts'
import { executionText } from '../context/terminal-ring.ts'
import { relativePath, workspaceUriOf } from '../workspace-path.ts'
import { answerTo } from './window-parts.ts'
import type { WindowTabs } from './window-tabs.ts'
import { UNSAVED } from './window-tabs.ts'

type Input = Readonly<Record<string, unknown>>

/** The most of a file a screenshot gives, as the app reads one. */
const MOST_FILE = 2 * 1024 * 1024

/** How long a command has to start: what is typed waits for the shell to draw its prompt. */
const STARTS_MS = 6000

/** What is typed as a command: words, and Enter after them. */
const COMMAND = /\S.*[\r\n]\s*$/s

/** Said when the editor told of no command after what was typed: a shell it does not hear, or a
 *  program that takes the keys without a word. */
const NOT_HEARD =
  'nothing was heard of it yet: the command may be starting, or this shell does not tell the editor its output (`screenshot` reads it later)'

export class WindowActs {
  constructor(
    private readonly tabs: WindowTabs,
    private readonly terminals: TerminalCapture,
  ) {}

  /** The acts by name, for the tool. */
  acts(): Readonly<Record<string, WindowAct>> {
    return {
      open: (input) => this.open(input),
      interact: (input) => this.interact(input),
      screenshot: (input) => this.screenshot(input),
      close: (input) => this.close(input),
    }
  }

  private async open(input: Input): Promise<string> {
    const kind = textOf(input, 'kind') ?? (textOf(input, 'path') === null ? 'terminal' : 'file')
    const opens: Readonly<Record<string, (input: Input) => Promise<string>>> = {
      file: (asked) => this.openFile(asked),
      terminal: (asked) => this.openTerminal(asked),
    }
    const open = opens[kind]
    if (open === undefined) throw new Error(`\`kind\` is file or terminal here, not ${kind}`)
    return open(input)
  }

  private async openFile(input: Input): Promise<string> {
    const path = textOf(input, 'path')
    if (path === null) throw new Error('`path` is needed to open a file')
    return this.show(workspaceUriOf(path), lineOf(input))
  }

  private async openTerminal(input: Input): Promise<string> {
    const command = textOf(input, 'command')
    const workdir = textOf(input, 'workdir')
    const terminal = vscode.window.createTerminal({
      name: command ?? 'Terminal',
      ...(workdir === null ? {} : { cwd: workspaceUriOf(workdir) }),
    })
    terminal.show(true)
    const key = this.tabs.terminalKey(terminal)
    if (command === null) return `${key} (terminal): opened`
    return `${key} (terminal): ${await this.typeInto(terminal, `${command}\n`, input)}`
  }

  private async interact(input: Input): Promise<string> {
    const key = textOf(input, 'tab') ?? ''
    const terminal = this.tabs.terminal(key)
    const typing = typeof input['input'] === 'string' ? input['input'] : null
    if (terminal !== null) {
      if (typing === null) throw new Error('`input` is what to type into a terminal')
      if (new TextEncoder().encode(typing).length > MOST_INPUT) {
        throw new Error(`\`input\` is at most ${MOST_INPUT} bytes`)
      }
      return `${key}: ${await this.typeInto(terminal, typing, input)}`
    }
    const file = this.tabs.file(key)
    if (file === null) throw new Error(`no tab ${key}: \`list\` says what is open`)
    return this.show(file.uri, lineOf(input))
  }

  private async screenshot(input: Input): Promise<string> {
    const key = textOf(input, 'tab') ?? ''
    const terminal = this.tabs.terminal(key)
    if (terminal !== null)
      return this.terminals.lastText(terminal) ?? `${key}: no command was heard in it yet`
    const file = this.tabs.file(key)
    if (file === null) throw new Error(`no tab ${key}: \`list\` says what is open`)
    await caughtUp([file.uri])
    const doc = await vscode.workspace.openTextDocument(file.uri)
    const text = doc.getText()
    const whole = text.length <= MOST_FILE ? '' : ' (its first 2 MB)'
    const unsaved = doc.isDirty ? `; ${UNSAVED}` : ''
    return `A file is read as text: it is below${whole}${unsaved}.\n\n${text.slice(0, MOST_FILE)}`
  }

  private async close(input: Input): Promise<string> {
    const key = textOf(input, 'tab') ?? ''
    const terminal = this.tabs.terminal(key)
    if (terminal !== null) {
      terminal.dispose()
      return `closed ${key}`
    }
    const file = this.tabs.file(key)
    if (file === null) throw new Error(`no tab ${key}: \`list\` says what is open`)
    // Closed now it would ask the person to save, and the call wait on their answer.
    if (file.tabs.some((tab) => tab.isDirty))
      throw new Error(`${key} holds changes the person has not saved: it is theirs to close`)
    await vscode.window.tabGroups.close([...file.tabs])
    return `closed ${key}`
  }

  private async show(uri: vscode.Uri, line: number | null): Promise<string> {
    await caughtUp([uri])
    const at = line === null ? null : new vscode.Position(line - 1, 0)
    await vscode.window.showTextDocument(uri, {
      preview: false,
      preserveFocus: true,
      ...(at === null ? {} : { selection: new vscode.Range(at, at) }),
    })
    const where = line === null ? '' : `, line ${line} in sight`
    const doc = vscode.workspace.textDocuments.find((one) => one.uri.toString() === uri.toString())
    const unsaved = doc?.isDirty === true ? `; ${UNSAVED}` : ''
    return `${this.tabs.fileKey(uri)} (file): ${relativePath(uri.fsPath)}${where}${unsaved}`
  }

  /** Types `text` and gives back what the terminal answered to it by the wait's end. */
  private async typeInto(terminal: vscode.Terminal, text: string, input: Input): Promise<string> {
    const type = (): void => terminal.sendText(typed(text), false)
    if (!this.terminals.captures) {
      type()
      return "typed; this editor does not tell a terminal's output"
    }
    // Typed sooner, a command may run before the editor hears its terminal.
    const ready = await this.terminals.ready(terminal)
    const wanted = textOf(input, 'wait_for')
    const { execution, since, shown } = await answerTo(
      {
        last: () => this.terminals.last(terminal),
        listen: (heard) => {
          const listening = this.terminals.onOutput((changed) => {
            if (changed === terminal) heard()
          })
          return () => listening.dispose()
        },
        after: (ms, end) => {
          const timer = setTimeout(end, ms)
          return () => clearTimeout(timer)
        },
      },
      type,
      { wanted, ms: waitOf(input), starts: ready && COMMAND.test(text) ? STARTS_MS : 0 },
    )
    const missed = shown ? '' : ' (the text waited for did not show)'
    const said = execution === null ? NOT_HEARD : executionText(execution, since)
    return `typed${missed}\n\n${said}`
  }
}
