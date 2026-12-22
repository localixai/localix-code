/**
 * The editor caught up with the files an agent wrote: the agent writes to the disk, and the editor
 * reads a change there a moment later, so a question asked at once is answered of what the file
 * was. Each file is opened, which also has its language server look at it, and waited for until
 * the editor holds what the disk does. A file the person has changed and not saved is theirs: it
 * stays as they see it, and is said to be older on disk.
 */
import * as vscode from 'vscode'

import { sameText } from './fresh-parts.ts'

/** The longest a change on disk is waited for: past it the editor is asked as it is. */
const MOST_MS = 3000

/** A file read past this is no source an agent edits. */
const MOST_BYTES = 2 * 1024 * 1024

/** What became of the files asked for: those open and current, and those the person holds unsaved. */
export interface CaughtUp {
  readonly docs: readonly vscode.TextDocument[]
  readonly unsaved: readonly vscode.TextDocument[]
}

/** The next change of `doc`, or the end of the wait. */
function changed(doc: vscode.TextDocument, ms: number): Promise<void> {
  return new Promise((done) => {
    const end = (): void => {
      clearTimeout(timer)
      listening.dispose()
      done()
    }
    const listening = vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.document === doc) end()
    })
    const timer = setTimeout(end, ms)
  })
}

async function current(uri: vscode.Uri, until: number): Promise<vscode.TextDocument | null> {
  let doc: vscode.TextDocument
  let disk: Uint8Array
  try {
    disk = await vscode.workspace.fs.readFile(uri)
    if (disk.byteLength > MOST_BYTES) return null
    doc = await vscode.workspace.openTextDocument(uri)
  } catch {
    // Deleted since, or no text: nothing is asked of it.
    return null
  }
  while (!doc.isDirty && !sameText(doc.getText(), disk)) {
    const left = until - Date.now()
    if (left <= 0) break
    await changed(doc, left)
    disk = await vscode.workspace.fs.readFile(uri)
  }
  return doc
}

/** `uris` opened, each once the editor holds what is on disk. */
export async function caughtUp(uris: readonly vscode.Uri[]): Promise<CaughtUp> {
  const until = Date.now() + MOST_MS
  const read = await Promise.all(uris.map((uri) => current(uri, until)))
  const docs = read.filter((doc) => doc !== null)
  return { docs, unsaved: docs.filter((doc) => doc.isDirty) }
}
