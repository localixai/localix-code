/**
 * What an agent does through the `window` tool in VS Code, by action: `open` a file in an editor
 * (at a line) or a terminal (with its program), `interact` (type into a terminal, show a file at
 * a line), `screenshot` (a tab read as text: a file's, a terminal's last command and output) and
 * `close`. A terminal's output is what the editor's shell integration captured; an editor
 * without it says so instead of guessing.
 */
import * as vscode from 'vscode'

import type { WindowAct } from '@localix-code/runtime'
import type { TerminalCapture } from '../context/terminal-capture.ts'
import { relativePath, uriOf } from '../workspace-path.ts'
import { MOST_INPUT, typed, waitFor, waitOf } from './window-parts.ts'
import type { WindowTabs } from './window-tabs.ts'

type Input = Readonly<Record<string, unknown>>

/** The most of a file a screenshot gives, as the app reads one. */
const MOST_FILE = 2 * 1024 * 1024

const textOf = (input: Input, key: string): string | null => {
  const value = input[key]
  return typeof value === 'string' && value.trim() !== '' ? value : null
}

const lineOf = (input: Input): number | null => {
  const value = input['line']
  return typeof value === 'number' && value >= 1 ? Math.floor(value) : null
}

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
    return this.show(uriOf(path), lineOf(input))
  }

  private async openTerminal(input: Input): Promise<string> {
    const command = textOf(input, 'command')
    const workdir = textOf(input, 'workdir')
    const terminal = vscode.window.createTerminal({
      name: command ?? 'Terminal',
      ...(workdir === null ? {} : { cwd: uriOf(workdir) }),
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
    if (terminal !== null) return this.output(terminal) ?? `${key}: no command run yet`
    const file = this.tabs.file(key)
    if (file === null) throw new Error(`no tab ${key}: \`list\` says what is open`)
    const text = (await vscode.workspace.openTextDocument(file.uri)).getText()
    const whole = text.length <= MOST_FILE
    return `A file is read as text: it is below${whole ? '' : ' (its first 2 MB)'}.\n\n${text.slice(0, MOST_FILE)}`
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
    await vscode.window.tabGroups.close([...file.tabs])
    return `closed ${key}`
  }

  private async show(uri: vscode.Uri, line: number | null): Promise<string> {
    const at = line === null ? null : new vscode.Position(line - 1, 0)
    await vscode.window.showTextDocument(uri, {
      preview: false,
      preserveFocus: true,
      ...(at === null ? {} : { selection: new vscode.Range(at, at) }),
    })
    const where = line === null ? '' : `, line ${line} in sight`
    return `${this.tabs.fileKey(uri)} (file): ${relativePath(uri.fsPath)}${where}`
  }

  /** Types `text` and gives back what the terminal showed by the wait's end. */
  private async typeInto(terminal: vscode.Terminal, text: string, input: Input): Promise<string> {
    terminal.sendText(typed(text), false)
    if (!this.terminals.captures) return "typed; this editor does not tell a terminal's output"
    const done = await waitFor(
      {
        read: () => this.output(terminal) ?? '',
        listen: (heard) => {
          const listening = this.terminals.onOutput((name) => {
            if (name === terminal.name) heard()
          })
          return () => listening.dispose()
        },
        after: (ms, end) => {
          const timer = setTimeout(end, ms)
          return () => clearTimeout(timer)
        },
      },
      textOf(input, 'wait_for'),
      waitOf(input),
    )
    const missed =
      textOf(input, 'wait_for') !== null && !done.shown ? ' (the text waited for did not show)' : ''
    return `typed${missed}\n\n${done.text || 'nothing shown yet'}`
  }

  private output(terminal: vscode.Terminal): string | null {
    return this.terminals.lastText(terminal.name)
  }
}
