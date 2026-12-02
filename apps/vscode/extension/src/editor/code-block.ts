/**
 * A code block's actions: its text inserted at the selection of the editor in focus as one edit,
 * opened as a new untitled document in its language, or typed into the active terminal (or a new
 * one) without running it, so the person reads it before pressing Enter.
 */
import * as vscode from 'vscode'

import { languageId } from './fence-language.ts'

const TERMINAL_NAME = 'Localix Code'

/** The editor to insert into: the active one, else the one visible on screen (a chat tab has focus). */
function targetEditor(): vscode.TextEditor | undefined {
  return vscode.window.activeTextEditor ?? vscode.window.visibleTextEditors[0]
}

/** Whether the text went in: false when no text editor is open. */
export async function insertCode(text: string): Promise<boolean> {
  const editor = targetEditor()
  if (editor === undefined) {
    void vscode.window.showInformationMessage('Open a file to insert the code into.')
    return false
  }
  const done = await editor.edit((edit) => {
    for (const selection of editor.selections) edit.replace(selection, text)
  })
  if (done) await vscode.window.showTextDocument(editor.document, editor.viewColumn)
  return done
}

export async function codeToFile(text: string, fence: string | null): Promise<void> {
  const language = languageId(fence, await vscode.languages.getLanguages())
  const document = await vscode.workspace.openTextDocument({ content: text, language })
  await vscode.window.showTextDocument(document, { preview: false })
}

export function codeToTerminal(text: string): void {
  const terminal = vscode.window.activeTerminal ?? vscode.window.createTerminal(TERMINAL_NAME)
  terminal.show(false)
  terminal.sendText(text.replace(/\n+$/, ''), false)
}
