/**
 * The editor behind `ContextReaders`: a selection's lines from the open document (unsaved text
 * included) or the file, the diagnostics, the captured terminals and git.
 */
import type { Lines } from '@localix-code/contracts'
import * as vscode from 'vscode'

import type { Log } from '../daemon/daemon-process.ts'
import type { GitHub } from '../github/github-api.ts'
import type { Git } from './git.ts'
import { problemsChipText } from './problems.ts'
import type { ContextReaders } from './resolve-draft.ts'
import type { TerminalCapture } from './terminal-capture.ts'

export interface ReaderDeps {
  readonly git: Git
  readonly terminals: TerminalCapture
  readonly github: GitHub
  readonly log: Log
}

async function readLines(path: string, lines: Lines): Promise<string | null> {
  const uri = vscode.Uri.file(path)
  const open = vscode.workspace.textDocuments.find((doc) => doc.uri.toString() === uri.toString())
  const document = open ?? (await vscode.workspace.openTextDocument(uri))
  const last = Math.min(lines.end, document.lineCount) - 1
  const first = Math.max(0, lines.start - 1)
  if (last < first) return null
  return document.getText(new vscode.Range(first, 0, last, document.lineAt(last).text.length))
}

export function contextReaders(deps: ReaderDeps): ContextReaders {
  return {
    lines: readLines,
    problems: async (path) => problemsChipText(path),
    terminal: async (name) => deps.terminals.lastText(name),
    changes: (folder, scope) => deps.git.diff(folder, scope === 'staged'),
    commit: (folder, hash) => deps.git.commitText(folder, hash),
    branch: (folder, base) => deps.git.branchText(folder, base),
    github: (kind, repo, number) => deps.github.text(kind, repo, number),
    log: (text) => deps.log.warn(text),
  }
}
