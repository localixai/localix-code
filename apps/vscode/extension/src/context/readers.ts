/**
 * The editor behind `ContextReaders`: a selection's lines from the open document (unsaved text
 * included) or the file through localixd, the diagnostics, the captured terminals, and git through
 * localixd.
 */
import type { Lines } from '@localix-code/contracts'
import * as vscode from 'vscode'

import type { Log } from '@localix-code/runtime'
import type { GitHub } from '../github/github-api.ts'
import type { ProjectFiles } from '../project/project-files.ts'
import type { ProjectGit } from '../project/project-git.ts'
import { problemsChipText } from './problems.ts'
import type { ContextReaders } from '@localix-code/runtime'
import type { TerminalCapture } from './terminal-capture.ts'

export interface ReaderDeps {
  readonly git: ProjectGit
  readonly files: ProjectFiles
  readonly terminals: TerminalCapture
  readonly github: GitHub
  readonly log: Log
}

/** Lines `start`..`end` (from 1) of a text; null when none of them is there. */
function linesOf(text: string, lines: Lines): string | null {
  const all = text.split('\n')
  const first = Math.max(0, lines.start - 1)
  const last = Math.min(lines.end, all.length)
  return last <= first ? null : all.slice(first, last).join('\n')
}

async function readLines(files: ProjectFiles, path: string, lines: Lines): Promise<string | null> {
  const uri = vscode.Uri.file(path)
  const open = vscode.workspace.textDocuments.find((doc) => doc.uri.toString() === uri.toString())
  const text = open === undefined ? await files.read(path) : open.getText()
  return text === null ? null : linesOf(text, lines)
}

export function contextReaders(deps: ReaderDeps): ContextReaders {
  return {
    lines: (path, lines) => readLines(deps.files, path, lines),
    problems: async (path) => problemsChipText(path),
    terminal: async (name) => deps.terminals.lastText(name),
    changes: (folder, scope) => deps.git.diff(folder, scope === 'staged'),
    commit: (folder, hash) => deps.git.commitText(folder, hash),
    branch: (folder, base) => deps.git.branchText(folder, base),
    github: (kind, repo, number) => deps.github.text(kind, repo, number),
    log: (text) => deps.log.warn(text),
  }
}
