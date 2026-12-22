/**
 * The `rename` tool: a symbol renamed everywhere it is used, by the language server, as the
 * editor's own Rename Symbol does, and the files saved, so that what the agent reads next has the
 * new name. All of it or none: a file the person has changes in, or one outside the folders of
 * the window, stops it before anything is written.
 */
import type { ToolOutput } from '@localix-code/runtime'
import { describeError } from '@localix-code/runtime'
import * as vscode from 'vscode'

import { caughtUp } from '../context/caught-up.ts'
import { ownUri, relativePath, workspaceUriOf } from '../workspace-path.ts'
import type { EditorParts } from './editor-parts.ts'
import type { Located } from './editor-tool-parts.ts'
import { renamedText, stillNamed } from './editor-tool-parts.ts'
import { placeOf } from './positions.ts'

type Input = Readonly<Record<string, unknown>>

type Changes = readonly (readonly [vscode.Uri, readonly vscode.TextEdit[]])[]

/** `edit` with each file changed once, under the name the window has it by: a server that knows
 *  one file by two names says each of its places twice. */
function once(edit: vscode.WorkspaceEdit): {
  readonly edit: vscode.WorkspaceEdit
  readonly changes: Changes
} {
  const changes: Changes = [
    ...new Map(
      edit
        .entries()
        .map(([uri, edits]) => [ownUri(uri), edits] as const)
        .map((change) => [String(change[0]), change] as const),
    ).values(),
  ]
  if (changes.length === edit.entries().length) return { edit, changes }
  const single = new vscode.WorkspaceEdit()
  for (const [uri, edits] of changes) single.set(uri, [...edits])
  return { edit: single, changes }
}

/** Why the files of a rename cannot be written, or null when they can. */
function refusal(uris: readonly vscode.Uri[]): string | null {
  const unsaved = vscode.workspace.textDocuments.filter(
    (doc) => doc.isDirty && uris.some((uri) => uri.toString() === doc.uri.toString()),
  )
  if (unsaved.length > 0)
    return `the person has changes not saved in ${unsaved.map((doc) => relativePath(doc.uri.fsPath)).join(', ')}: ask them to save first; nothing was renamed`
  for (const uri of uris) {
    try {
      workspaceUriOf(uri.fsPath)
    } catch (error) {
      return `${describeError(error)}; nothing was renamed`
    }
  }
  return null
}

/** Saves each of `uris` as the editor holds it now; those that would not be saved. */
async function saved(uris: readonly vscode.Uri[]): Promise<readonly string[]> {
  const left: string[] = []
  for (const uri of uris) {
    const doc = await vscode.workspace.openTextDocument(uri)
    if (doc.isDirty && !(await doc.save())) left.push(relativePath(uri.fsPath))
  }
  return left
}

/** Where the files of a rename still say the old name. */
async function leftNamed(uris: readonly vscode.Uri[], name: string): Promise<readonly Located[]> {
  const docs = await Promise.all(uris.map((uri) => vscode.workspace.openTextDocument(uri)))
  return docs.flatMap((doc) => stillNamed(relativePath(doc.uri.fsPath), doc.getText(), name))
}

/** What the language server changes, and what the answer adds. */
interface Renaming {
  readonly answer: vscode.WorkspaceEdit
  readonly note: string | null
}

async function asked(parts: EditorParts, input: Input, to: string): Promise<Renaming> {
  const { doc, at, note } = await placeOf(parts, input)
  // One that has read half the project would rename in that half.
  if (!(await parts.servers.ready(doc)))
    throw new Error('the language server is still reading the project: ask again in a while')
  const answer = await vscode.commands.executeCommand<vscode.WorkspaceEdit | undefined>(
    'vscode.executeDocumentRenameProvider',
    doc.uri,
    at,
    to,
  )
  return { answer: answer ?? new vscode.WorkspaceEdit(), note }
}

/** Which text of each open file the editor holds. */
const versions = (): string =>
  vscode.workspace.textDocuments.map(({ uri, version }) => `${String(uri)} ${version}`).join('\n')

/** The changes for `to`, of the files as they are on disk: one written a moment ago would be
 *  changed as it was, and the editor then not save it over the newer one. */
async function renaming(parts: EditorParts, input: Input, to: string): Promise<Renaming> {
  const first = await asked(parts, input, to)
  const held = versions()
  await caughtUp(first.answer.entries().map(([uri]) => ownUri(uri)))
  return versions() === held ? first : asked(parts, input, to)
}

export async function rename(parts: EditorParts, input: Input): Promise<ToolOutput> {
  const to = input['to']
  if (typeof to !== 'string' || to.trim() === '') throw new Error('`to` is the new name')
  const { answer, note } = await renaming(parts, input, to.trim())
  const { edit, changes } = once(answer)
  if (changes.length === 0)
    throw new Error(
      `no language server here renames ${String(input['symbol'])}; nothing was renamed`,
    )
  const uris = changes.map(([uri]) => uri)
  const why = refusal(uris)
  if (why !== null) throw new Error(why)
  if (!(await vscode.workspace.applyEdit(edit)))
    throw new Error('the editor did not take the change; nothing was renamed')
  const left = await saved(uris)
  const from = String(input['symbol'])
  const text = renamedText(
    { from, to: to.trim() },
    changes.map(([uri, edits]) => ({ path: relativePath(uri.fsPath), places: edits.length })),
    await leftNamed(uris, from),
  )
  const unsaved =
    left.length > 0 ? [`(not saved, and to be saved by the person: ${left.join(', ')})`] : []
  return { text: [text, ...unsaved, ...(note === null ? [] : [note])].join('\n'), isError: false }
}
