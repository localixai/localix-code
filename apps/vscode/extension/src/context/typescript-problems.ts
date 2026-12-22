/**
 * TypeScript's and JavaScript's problems asked of their server outright, by the command the
 * editor's own TypeScript support offers extensions for it: answered of the files as they are now.
 * Heard as events they cannot be told from old ones, since a file clean before a change and after
 * it is no news to that server. Null where there is no such command (an older editor, another
 * TypeScript support): the events are what is left then.
 */
import * as vscode from 'vscode'

import type { Found } from './typescript-found.ts'
import { foundIn } from './typescript-found.ts'

const COMMAND = 'typescript.tsserverRequest'

/** What is asked of a file: what does not parse, and what does not type. */
const KINDS = ['syntacticDiagnosticsSync', 'semanticDiagnosticsSync'] as const

/**
 * Until the server has read the project `doc` is in: it takes this question after that, while the
 * editor has another, which knows the open files alone, answer for it until then.
 */
export async function typescriptRead(doc: vscode.TextDocument): Promise<true> {
  try {
    await vscode.commands.executeCommand(COMMAND, KINDS[0], { file: doc.uri })
  } catch {
    // No such command here: the server is asked as it is.
  }
  return true
}

/** The problems of `doc` now, or null when the server cannot be asked. */
export async function typescriptProblems(
  doc: vscode.TextDocument,
): Promise<readonly Found[] | null> {
  try {
    const answers = await Promise.all(
      KINDS.map((kind) => vscode.commands.executeCommand(COMMAND, kind, { file: doc.uri })),
    )
    const found = answers.map(foundIn)
    return found.some((one) => one === null) ? null : found.flatMap((one) => one ?? [])
  } catch {
    return null
  }
}
