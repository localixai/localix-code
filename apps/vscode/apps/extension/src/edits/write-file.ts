/**
 * The core's `write` effect: a file's whole text replaced as one edit the person can undo, only
 * while it still reads what the core expects (the agent may have changed it again since). A
 * document that had no unsaved changes is saved after, so the file on disk matches; one with
 * unsaved changes is left for the person to save.
 */
import * as vscode from 'vscode'

/** Whether the edit was applied. */
export async function writeIfUnchanged(
  path: string,
  expected: string,
  text: string,
): Promise<boolean> {
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(path))
  if (document.getText() !== expected) return false
  const wasDirty = document.isDirty
  const whole = new vscode.Range(0, 0, document.lineCount, 0)
  const edit = new vscode.WorkspaceEdit()
  edit.replace(document.uri, document.validateRange(whole), text)
  if (!(await vscode.workspace.applyEdit(edit))) return false
  if (!wasDirty) await document.save()
  return true
}
