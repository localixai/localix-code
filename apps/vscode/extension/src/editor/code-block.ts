/**
 * A code block's actions: its text inserted at the selection of the editor in focus as one edit,
 * opened as a new untitled document in its language, or typed into the active terminal (or a new
 * one) without running it, so the person reads it before pressing Enter. A shell runs each line of
 * a longer block as it comes, so such a block is asked about first, its lines shown.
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

/** What a terminal takes as a key of its own (Escape, Ctrl+C), all but the tab and the line ends. */
const KEYS = /[^\P{Cc}\t\r\n]/gu

/** Types `text` into the terminal: one line waits for Enter; several run, on the person's word. */
export async function codeToTerminal(text: string): Promise<void> {
  const typed = text.replace(KEYS, '').replace(/\s+$/, '')
  const lines = typed.split(/\r\n|\r|\n/).length
  const runs = lines > 1
  if (runs && !(await runsAgreed(typed, lines))) return
  const terminal = vscode.window.activeTerminal ?? vscode.window.createTerminal(TERMINAL_NAME)
  terminal.show(false)
  terminal.sendText(typed, runs)
}

async function runsAgreed(text: string, lines: number): Promise<boolean> {
  const run = `Run ${lines} Lines`
  const answer = await vscode.window.showWarningMessage(
    `Run these ${lines} lines in the terminal? They run at once, not when you press Enter.`,
    { modal: true, detail: text },
    run,
  )
  return answer === run
}
