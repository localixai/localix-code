/**
 * What the editor's tools answer from, and the step before each of them: the files a question may
 * turn on brought up to date with the disk (`caught-up.ts`). That is the file asked about, and
 * those the agents changed: a language server hears of a change in a file nobody opened a while
 * later, and would tell of the code as it was.
 */
import * as vscode from 'vscode'

import type { CaughtUp } from '../context/caught-up.ts'
import { caughtUp } from '../context/caught-up.ts'
import type { LanguageServers } from '../context/language-servers.ts'
import type { ProblemClock } from '../context/problem-clock.ts'
import { ownUri } from '../workspace-path.ts'

export interface EditorParts {
  readonly clock: ProblemClock
  readonly servers: LanguageServers
  /** The files the agents changed in the open chats, by their whole paths. */
  readonly changed: () => readonly string[]
}

/** The most files brought up to date for one answer, the last changed first. */
const MOST_FILES = 20

/** The files the agents changed, by the names the window has them by, the last changed first. */
export const editedIn = ({ changed }: EditorParts): readonly vscode.Uri[] =>
  changed()
    .toReversed()
    .map((path) => ownUri(vscode.Uri.file(path)))

/** `asked` and the files the agents changed, up to date. */
export function current(parts: EditorParts, asked: readonly vscode.Uri[] = []): Promise<CaughtUp> {
  const byName = new Map([...asked, ...editedIn(parts)].map((uri) => [String(uri), uri] as const))
  return caughtUp([...byName.values()].slice(0, MOST_FILES + asked.length))
}

/** Whether `doc` is the file at `uri`. */
export const isAt = (doc: vscode.TextDocument, uri: vscode.Uri): boolean =>
  String(doc.uri) === String(uri)
