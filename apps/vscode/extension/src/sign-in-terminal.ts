/**
 * An agent's own sign-in program (ACP's terminal way, its command as localixd gives it) run in a
 * terminal of the editor, where the person answers it; when that terminal closes, the harnesses
 * are asked again, so the agent's new state reaches the panel as an event of its own.
 */
import type { SignInCommand } from '@localix-code/contracts'
import * as vscode from 'vscode'

export function runSignIn(name: string, command: SignInCommand, onClosed: () => void): void {
  const [program, ...args] = command.argv
  if (program === undefined) return
  const terminal = vscode.window.createTerminal({
    name: `Sign in: ${name}`,
    shellPath: program,
    shellArgs: args,
    env: Object.fromEntries(command.env.map((each) => [each.name, each.value])),
  })
  const closed = vscode.window.onDidCloseTerminal((which) => {
    if (which !== terminal) return
    closed.dispose()
    onClosed()
  })
  terminal.show()
}
