/**
 * The editor's diagnostics read for a problems chip and counted for the `@` list: one file's, or
 * the whole workspace's, mapped to the pure `Problem` that `problems-text.ts` formats.
 */
import * as vscode from 'vscode'

import { relativePath } from '../workspace-path.ts'
import type { Problem, Severity } from './problems-text.ts'
import { problemsText } from './problems-text.ts'

const SEVERITY: Readonly<Record<vscode.DiagnosticSeverity, Severity>> = {
  [vscode.DiagnosticSeverity.Error]: 'error',
  [vscode.DiagnosticSeverity.Warning]: 'warning',
  [vscode.DiagnosticSeverity.Information]: 'info',
  [vscode.DiagnosticSeverity.Hint]: 'hint',
}

function sourceOf(diagnostic: vscode.Diagnostic): string | null {
  const code = typeof diagnostic.code === 'object' ? String(diagnostic.code.value) : diagnostic.code
  const parts = [diagnostic.source, code === undefined ? undefined : String(code)].filter(
    (part): part is string => part !== undefined && part.length > 0,
  )
  return parts.length > 0 ? parts.join(' ') : null
}

function toProblem(uri: vscode.Uri, diagnostic: vscode.Diagnostic): Problem {
  return {
    path: relativePath(uri.fsPath),
    line: diagnostic.range.start.line + 1,
    column: diagnostic.range.start.character + 1,
    severity: SEVERITY[diagnostic.severity],
    message: diagnostic.message,
    source: sourceOf(diagnostic),
  }
}

function entries(
  path: string | null,
): readonly (readonly [vscode.Uri, readonly vscode.Diagnostic[]])[] {
  if (path === null) return vscode.languages.getDiagnostics()
  const uri = vscode.Uri.file(path)
  return [[uri, vscode.languages.getDiagnostics(uri)]]
}

/** Every problem of one file, or of the workspace for null. */
export function readProblems(path: string | null): readonly Problem[] {
  return entries(path).flatMap(([uri, list]) =>
    list.map((diagnostic) => toProblem(uri, diagnostic)),
  )
}

/** The problems as a chip's text. */
export function problemsChipText(path: string | null): string {
  return problemsText(readProblems(path)).text
}

/** How many problems one file, or the workspace, has. */
export function countProblems(path: string | null): number {
  return entries(path).reduce((sum, [, list]) => sum + list.length, 0)
}
