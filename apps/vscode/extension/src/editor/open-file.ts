/**
 * Opening what the chat points at in the editor: a file at its lines, selected and centred, in
 * the editor in focus or beside it; a folder (or a file the text editor cannot show, an image)
 * revealed in the explorer or opened by the editor's own viewer. The lines gone to are lit a
 * moment, as the app lights a place it takes the person to.
 */
import { stat } from 'node:fs/promises'

import type { Lines } from '@localix-code/contracts'
import * as vscode from 'vscode'

/** The range from the start of the first line to the end of the last, clamped to the document. */
function rangeOf(document: vscode.TextDocument, lines: Lines): vscode.Range {
  const last = Math.max(0, Math.min(lines.end, document.lineCount) - 1)
  const first = Math.max(0, Math.min(lines.start - 1, last))
  return new vscode.Range(first, 0, last, document.lineAt(last).text.length)
}

/** How long lines gone to stay lit: the app's `.revealed` runs as long. */
const LIT_MS = 1600
let litLines: vscode.TextEditorDecorationType | undefined
let litTimer: ReturnType<typeof setTimeout> | undefined

/** `range` of `editor` lit with the editor's own colour for a range it goes to, then let go. */
function light(editor: vscode.TextEditor, range: vscode.Range): void {
  litLines ??= vscode.window.createTextEditorDecorationType({
    backgroundColor: new vscode.ThemeColor('editor.rangeHighlightBackground'),
    isWholeLine: true,
  })
  const decoration = litLines
  editor.setDecorations(decoration, [range])
  clearTimeout(litTimer)
  litTimer = setTimeout(() => editor.setDecorations(decoration, []), LIT_MS)
}

export async function revealInExplorer(path: string): Promise<void> {
  await vscode.commands.executeCommand('revealInExplorer', vscode.Uri.file(path))
}

async function isFolder(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory()
  } catch {
    // A path that is not there is opened as a file; the editor says it is missing.
    return false
  }
}

export async function openFile(path: string, lines: Lines | null, side: boolean): Promise<void> {
  if (await isFolder(path)) return revealInExplorer(path)
  const uri = vscode.Uri.file(path)
  const column = side ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active
  let document: vscode.TextDocument
  try {
    document = await vscode.workspace.openTextDocument(uri)
  } catch {
    // Not text (an image, a binary): the editor's own viewer for it.
    await vscode.commands.executeCommand('vscode.open', uri, { viewColumn: column })
    return
  }
  const range = lines === null ? null : rangeOf(document, lines)
  const editor = await vscode.window.showTextDocument(document, {
    viewColumn: column,
    preview: true,
    ...(range === null ? {} : { selection: range }),
  })
  if (range === null) return
  editor.revealRange(range, vscode.TextEditorRevealType.InCenter)
  light(editor, range)
}
