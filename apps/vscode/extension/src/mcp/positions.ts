/**
 * A place in the code as an agent names one (a file, a line, the symbol on it), found in the
 * editor, and the places the editor answers with, as lines the agent reads. An agent counts lines
 * in the file as it last read it: when the symbol is not on the line it says, the nearest line
 * that has it is taken, and the answer says so.
 */
import * as vscode from 'vscode'

import { ownUri, relativePath, workspaceUriOf } from '../workspace-path.ts'
import type { EditorParts } from './editor-parts.ts'
import { current, isAt } from './editor-parts.ts'
import type { Located } from './editor-tool-parts.ts'
import { nearest, positionInput } from './editor-tool-parts.ts'

/** At most this many places or symbols in one answer. */
export const MAX_FOUND = 100

type Input = Readonly<Record<string, unknown>>

/** A place found, and what the answer adds when it was not on the line asked. */
export interface Found {
  readonly doc: vscode.TextDocument
  readonly at: vscode.Position
  readonly note: string | null
}

/** The place a tool's input names; an `Error` says what is wrong in words. */
export async function placeOf(parts: EditorParts, input: Input): Promise<Found> {
  const asked = positionInput(input)
  if (typeof asked === 'string') throw new Error(asked)
  const uri = workspaceUriOf(asked.path)
  const { docs } = await current(parts, [uri])
  const doc = docs.find((one) => isAt(one, uri))
  if (doc === undefined) throw new Error(`${asked.path} cannot be read as text: is it there?`)
  const found = nearest(doc.getText().split(/\r?\n/), asked)
  if (found === null)
    throw new Error(`${asked.symbol} is nowhere in ${asked.path}: read it again for its names`)
  const moved = found.line === asked.line
  return {
    doc,
    at: new vscode.Position(found.line, found.column),
    note: moved
      ? null
      : `(${asked.symbol} is not on line ${asked.line + 1} now: taken from line ${found.line + 1})`,
  }
}

type Place = vscode.Location | vscode.LocationLink

const targetOf = (place: Place): { uri: vscode.Uri; range: vscode.Range } =>
  'targetUri' in place
    ? { uri: ownUri(place.targetUri), range: place.targetSelectionRange ?? place.targetRange }
    : { uri: ownUri(place.uri), range: place.range }

/** A file's lines: of the editor when it holds it, else read from the disk, so that a hundred
 *  places do not have a hundred files opened for the language server; none for one that is gone. */
async function linesOf(uri: vscode.Uri): Promise<readonly string[]> {
  const open = vscode.workspace.textDocuments.find((doc) => doc.uri.toString() === uri.toString())
  if (open !== undefined) return open.getText().split(/\r?\n/)
  try {
    return new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)).split(/\r?\n/)
  } catch {
    return []
  }
}

/** Places with the text of their lines, each file read once. */
export async function located(places: readonly Place[]): Promise<readonly Located[]> {
  const targets = places.map(targetOf)
  const files = new Map<string, Promise<readonly string[]>>()
  for (const { uri } of targets.slice(0, MAX_FOUND)) {
    const key = uri.toString()
    if (!files.has(key)) files.set(key, linesOf(uri))
  }
  return Promise.all(
    targets.map(async ({ uri, range }) => {
      const lines = (await files.get(uri.toString())) ?? []
      return {
        path: relativePath(uri.fsPath),
        line: range.start.line + 1,
        column: range.start.character + 1,
        text: lines[range.start.line] ?? '',
      }
    }),
  )
}
