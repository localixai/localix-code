/**
 * The extension's entry. In a trusted folder the host starts on activation (the daemon's process,
 * the chat's pages, the editor's context, the status bar) and the commands are registered; in a
 * folder not trusted nothing of that runs (`trust/restricted.ts`) until the person grants trust,
 * and then it starts in the same window. The chat view's one provider (`ChatView`) is registered
 * either way, so the view is there and is handed from one to the other. On deactivation the
 * daemon's input is closed, and only then the log, so its last lines never reach a closed
 * channel. Closing VS Code never cancels a turn (S22): through a running `serve` it goes on there.
 */
import * as vscode from 'vscode'

import { registerCommands } from './commands/register.ts'
import type { Chat } from './chat.ts'
import { startHost } from './host.ts'
import { SafeLog } from './safe-log.ts'
import { startRestricted } from './trust/restricted.ts'
import { ChatView } from './webview/chat-view.ts'

let running: { chat: Chat | null; readonly log: SafeLog } | null = null

export function activate(context: vscode.ExtensionContext): void {
  const log = new SafeLog(vscode.window.createOutputChannel('Localix Code', { log: true }))
  const current: { chat: Chat | null; readonly log: SafeLog } = { chat: null, log }
  running = current
  const chatView = new ChatView()
  context.subscriptions.push(chatView.register())
  const start = (): void => {
    const deps = startHost(context, log, chatView)
    current.chat = deps.chat
    context.subscriptions.push(...registerCommands(deps))
  }
  if (vscode.workspace.isTrusted) {
    start()
    return
  }
  log.info('this folder is not trusted: nothing starts until it is (Manage Workspace Trust)')
  const restricted = startRestricted(context, chatView)
  const granted = vscode.workspace.onDidGrantWorkspaceTrust(() => {
    granted.dispose()
    restricted.dispose()
    log.info('the folder is trusted now: starting')
    start()
  })
  context.subscriptions.push(restricted, granted)
}

export async function deactivate(): Promise<void> {
  const current = running
  running = null
  if (current === null) return
  try {
    await current.chat?.dispose()
  } finally {
    current.log.close()
  }
}
