/**
 * The light bulb's Localix actions, in every language: "Fix with Localix" for the problems under
 * the cursor or selection, and "Ask Localix about this" for a selection. Each runs a command that
 * puts the right chips (and a short line of text) into the chat.
 */
import type { DraftPart, Lines } from '@localix-code/contracts'
import * as vscode from 'vscode'

import { selectionLines } from '@localix-code/runtime'

export const FIX_COMMAND = 'localix.fixWithLocalix'
export const ASK_COMMAND = 'localix.askAboutSelection'

/** The lines of all the problems in range together. */
function spanOf(diagnostics: readonly vscode.Diagnostic[]): Lines {
  const starts = diagnostics.map((diagnostic) => diagnostic.range.start.line)
  const ends = diagnostics.map((diagnostic) =>
    selectionLines(diagnostic.range.start, diagnostic.range.end),
  )
  return { start: Math.min(...starts) + 1, end: Math.max(...ends.map((lines) => lines.end)) }
}

/** What "Fix with Localix" inserts: the lines with the problems, the file's problems, a request. */
export function fixParts(path: string, lines: Lines, messages: readonly string[]): DraftPart[] {
  const what = messages.length === 1 ? 'this problem' : 'these problems'
  return [
    { kind: 'ref', ref: { kind: 'selection', path, lines } },
    { kind: 'ref', ref: { kind: 'problems', path } },
    { kind: 'text', text: `Fix ${what}. ` },
  ]
}

export function askParts(path: string, lines: Lines): DraftPart[] {
  return [{ kind: 'ref', ref: { kind: 'selection', path, lines } }]
}

export class LocalixCodeActions implements vscode.CodeActionProvider {
  static readonly kinds = [vscode.CodeActionKind.QuickFix, vscode.CodeActionKind.RefactorRewrite]

  register(): vscode.Disposable {
    return vscode.languages.registerCodeActionsProvider({ scheme: 'file' }, this, {
      providedCodeActionKinds: LocalixCodeActions.kinds,
    })
  }

  provideCodeActions(
    document: vscode.TextDocument,
    range: vscode.Range | vscode.Selection,
    context: vscode.CodeActionContext,
  ): vscode.CodeAction[] {
    const path = document.uri.fsPath
    const actions: vscode.CodeAction[] = []
    if (context.diagnostics.length > 0) {
      const fix = new vscode.CodeAction('Fix with Localix', vscode.CodeActionKind.QuickFix)
      const messages = context.diagnostics.map((diagnostic) => diagnostic.message)
      fix.command = {
        command: FIX_COMMAND,
        title: fix.title,
        arguments: [path, spanOf(context.diagnostics), messages],
      }
      fix.diagnostics = [...context.diagnostics]
      actions.push(fix)
    }
    if (!range.isEmpty) {
      const ask = new vscode.CodeAction(
        'Ask Localix about this',
        vscode.CodeActionKind.RefactorRewrite,
      )
      ask.command = {
        command: ASK_COMMAND,
        title: ask.title,
        arguments: [path, selectionLines(range.start, range.end)],
      }
      actions.push(ask)
    }
    return actions
  }
}
