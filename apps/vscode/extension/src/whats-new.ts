/**
 * After the extension was updated (its version newer than the one the last run saw, kept in the
 * global state), a quiet note with "What's New", which opens the bundled `CHANGELOG.md` in the
 * Markdown preview. A first install says nothing.
 */
import * as vscode from 'vscode'

import type { NativeCenter } from './notify/center.ts'
import { wasUpdated } from './daemon/install/update-policy.ts'

const LAST_VERSION = 'localix.lastVersion'

export function announceUpdate(
  context: vscode.ExtensionContext,
  version: string,
  center: NativeCenter,
): void {
  const stored = context.globalState.get<unknown>(LAST_VERSION)
  const previous = typeof stored === 'string' ? stored : null
  if (previous === version) return
  void context.globalState.update(LAST_VERSION, version).then(undefined, () => undefined)
  if (!wasUpdated(previous, version)) return
  void center
    .show({
      kind: 'done',
      id: `updated-${version}`,
      title: `Localix Code updated to ${version}.`,
      detail: null,
      actions: [{ id: 'changes', label: "What's New" }],
    })
    .then((choice) => {
      if (choice !== 'changes') return undefined
      const changelog = vscode.Uri.joinPath(context.extensionUri, 'CHANGELOG.md')
      return vscode.commands.executeCommand('markdown.showPreview', changelog)
    })
}
