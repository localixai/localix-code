/**
 * The extension in a folder the person has not trusted (the editor's Restricted Mode): agents
 * read, edit and run commands in the folder, so nothing of ours runs there. The chat view says so
 * in one line with Trust This Folder…, the editor's own trust editor, and every command the
 * manifest contributes says the same line and does nothing else. No engine is looked for,
 * downloaded or started, no agent runs and no setting is read; `extension.ts` starts the host
 * when trust is granted, in the same window.
 */
import { randomBytes } from 'node:crypto'

import * as vscode from 'vscode'

import type { ChatView } from '../webview/chat-view.ts'
import type { WaitWords } from '../webview/page-html.ts'
import { waitPageHtml } from '../webview/page-html.ts'

const WORDS: WaitWords = {
  line: 'Localix Code works in a folder you trust: its agents read, edit and run commands here.',
  action: 'Trust This Folder…',
}

/** The editor's own Manage Workspace Trust. */
const TRUST_COMMAND = 'workbench.trust.manage'

const askTrust = (): void => void vscode.commands.executeCommand(TRUST_COMMAND)

/** What every command of ours does here: the same line, its one button the trust editor. */
async function sayTrustFirst(): Promise<void> {
  const picked = await vscode.window.showInformationMessage(WORDS.line, WORDS.action)
  if (picked === WORDS.action) askTrust()
}

/** The commands a manifest contributes, by id; an entry with no id is left out. */
function contributedCommands(manifest: unknown): readonly string[] {
  const contributes = (manifest as { readonly contributes?: unknown } | null)?.contributes
  const list = (contributes as { readonly commands?: unknown } | undefined)?.commands
  if (!Array.isArray(list)) return []
  return list.flatMap((entry: unknown) => {
    const { command } = (entry ?? {}) as Record<string, unknown>
    return typeof command === 'string' ? [command] : []
  })
}

/**
 * Draws the waiting page into the chat view. The page has one button, so any message it posts is
 * that press: its content is not read.
 */
function drawPage(extensionUri: vscode.Uri, view: vscode.WebviewView): vscode.Disposable {
  const root = vscode.Uri.joinPath(extensionUri, 'dist', 'webview')
  const { webview } = view
  webview.options = { enableScripts: true, localResourceRoots: [root] }
  const pressed = webview.onDidReceiveMessage(askTrust)
  webview.html = waitPageHtml(
    {
      cspSource: webview.cspSource,
      nonce: randomBytes(16).toString('base64'),
      style: webview.asWebviewUri(vscode.Uri.joinPath(root, 'index.css')).toString(),
      place: 'sidebar',
    },
    WORDS,
  )
  return pressed
}

/** The view's page and a stand-in for every command, until disposed when trust is granted. */
export function startRestricted(
  context: vscode.ExtensionContext,
  chatView: ChatView,
): vscode.Disposable {
  const drawn: vscode.Disposable[] = []
  chatView.serve((view) => drawn.push(drawPage(context.extensionUri, view)))
  const commands = contributedCommands(context.extension.packageJSON).map((id) =>
    vscode.commands.registerCommand(id, sayTrustFirst),
  )
  return new vscode.Disposable(() => {
    for (const part of [...drawn.splice(0), ...commands]) part.dispose()
  })
}
