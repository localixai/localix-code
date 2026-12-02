/**
 * The extension's entry: on activation the host starts (the daemon's process, the chat's pages,
 * the editor's context, the status bar) and the commands are registered; on deactivation the
 * daemon's input is closed, and only then the log, so its last lines never reach a closed
 * channel. Closing VS Code never cancels a turn (S22): through a running `serve` it goes on there.
 */
import * as vscode from 'vscode'

import { registerCommands } from './commands/register.ts'
import type { Chat } from './chat.ts'
import { startHost } from './host.ts'
import { SafeLog } from './safe-log.ts'

let running: { readonly chat: Chat; readonly log: SafeLog } | null = null

export function activate(context: vscode.ExtensionContext): void {
  const log = new SafeLog(vscode.window.createOutputChannel('Localix Code', { log: true }))
  const deps = startHost(context, log)
  running = { chat: deps.chat, log }
  context.subscriptions.push(...registerCommands(deps))
}

export async function deactivate(): Promise<void> {
  const current = running
  running = null
  if (current === null) return
  try {
    await current.chat.dispose()
  } finally {
    current.log.close()
  }
}
