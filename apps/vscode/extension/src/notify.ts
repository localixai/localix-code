/**
 * Telling the person outside the chat (the `notify` effect): a message at its level with an
 * "Open" action that reveals the chat on the session it is about.
 */
import type { SessionId } from '@localix-code/contracts'
import * as vscode from 'vscode'

const SHOW: Readonly<
  Record<
    'info' | 'warning' | 'error',
    (text: string, ...actions: string[]) => Thenable<string | undefined>
  >
> = {
  info: (text, ...actions) => vscode.window.showInformationMessage(text, ...actions),
  warning: (text, ...actions) => vscode.window.showWarningMessage(text, ...actions),
  error: (text, ...actions) => vscode.window.showErrorMessage(text, ...actions),
}

export function notify(
  level: 'info' | 'warning' | 'error',
  text: string,
  session: SessionId | null,
  open: (session: SessionId | null) => void,
): void {
  void Promise.resolve(SHOW[level](text, 'Open')).then((choice) => {
    if (choice === 'Open') open(session)
  })
}
