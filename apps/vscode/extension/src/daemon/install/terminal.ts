/**
 * The fallback when the built-in installer fails: after the person confirms, a terminal runs the
 * official install line where they can watch it; when that terminal closes, the daemon is tried
 * again.
 */
import * as vscode from 'vscode'

const INSTALL_COMMAND = 'curl -fsSL https://dl.localix.ai/install.sh | sh'

export async function installInTerminal(onDone: () => void): Promise<void> {
  const choice = await vscode.window.showInformationMessage(
    'Install localixd, the Localix daemon?',
    {
      modal: true,
      detail: `A terminal will run:\n${INSTALL_COMMAND}\n\nIt checks the release signature, installs to ~/.localixd/bin and links ~/.local/bin/localixd.`,
    },
    'Install',
  )
  if (choice !== 'Install') return
  const terminal = vscode.window.createTerminal({ name: 'Install localixd' })
  const closed = vscode.window.onDidCloseTerminal((which) => {
    if (which !== terminal) return
    closed.dispose()
    onDone()
  })
  terminal.show()
  terminal.sendText(INSTALL_COMMAND, true)
}
