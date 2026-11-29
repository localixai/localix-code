/**
 * After the extension was updated (its version newer than the one the last run saw, kept in the
 * global state), a quiet note with "What's New", which opens the bundled `CHANGELOG.md` in the
 * Markdown preview. A first install says nothing.
 */
import * as vscode from 'vscode'

import { wasUpdated } from './daemon/install/update-policy.ts'

const LAST_VERSION = 'localix.lastVersion'

export function announceUpdate(context: vscode.ExtensionContext, version: string): void {
  const stored = context.globalState.get<unknown>(LAST_VERSION)
  const previous = typeof stored === 'string' ? stored : null
  if (previous === version) return
  void context.globalState.update(LAST_VERSION, version).then(undefined, () => undefined)
  if (!wasUpdated(previous, version)) return
  void Promise.resolve(
    vscode.window.showInformationMessage(`Localix ACP Client updated to ${version}.`, "What's New"),
  ).then((choice) => {
    if (choice !== "What's New") return undefined
    const changelog = vscode.Uri.joinPath(context.extensionUri, 'CHANGELOG.md')
    return vscode.commands.executeCommand('markdown.showPreview', changelog)
  })
}
