/**
 * The requests made from where the code is: the editor's Localix Code menu on a selection
 * (Explain, Review, Write Tests) and the Test Explorer's "Fix with Localix" on a failed test's
 * message. Each puts the chips and what to do into the chat; the person sends it.
 */
import type { DraftPart } from '@localix-code/contracts'
import * as vscode from 'vscode'

import type { Chat } from '../chat.ts'
import { testFailureArgs } from './command-args.ts'
import { explainParts, reviewParts, testFailureParts, testsParts } from './request-parts.ts'
import type { Lines } from './selection.ts'
import { selectionLines } from './selection.ts'

type Ask = (path: string, lines: Lines) => readonly DraftPart[]

/** The active editor's file and the lines of its first selection, when it is a file on disk. */
function selected(): { readonly path: string; readonly lines: Lines } | null {
  const editor = vscode.window.activeTextEditor
  if (editor === undefined || editor.document.uri.scheme !== 'file') return null
  const { start, end } = editor.selection
  return { path: editor.document.uri.fsPath, lines: selectionLines(start, end) }
}

function onSelection(chat: Chat, id: string, ask: Ask): vscode.Disposable {
  return vscode.commands.registerCommand(id, () => {
    const here = selected()
    return here === null ? undefined : chat.insert(ask(here.path, here.lines))
  })
}

export function editorRequestCommands(chat: Chat): vscode.Disposable[] {
  return [
    onSelection(chat, 'localix.explainSelection', explainParts),
    onSelection(chat, 'localix.reviewSelection', reviewParts),
    onSelection(chat, 'localix.testSelection', testsParts),
    vscode.commands.registerCommand('localix.fixTestFailure', (arg: unknown) => {
      const failure = testFailureArgs(arg)
      return failure === null ? undefined : chat.insert(testFailureParts(failure))
    }),
  ]
}
