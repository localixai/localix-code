/** The documents the editor holds, by the address of their file. */
import * as vscode from 'vscode'

/** Whether `doc` is the file at `uri`. */
export const isAt = (doc: vscode.TextDocument, uri: vscode.Uri): boolean =>
  String(doc.uri) === String(uri)

/** The document open at `uri`, with what is not saved in it; undefined when none is. */
export const openAt = (uri: vscode.Uri): vscode.TextDocument | undefined =>
  vscode.workspace.textDocuments.find((doc) => isAt(doc, uri))
