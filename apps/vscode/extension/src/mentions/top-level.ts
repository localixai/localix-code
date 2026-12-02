/**
 * The top of the `@` list. Nothing typed: the open editors (the active one first), files opened
 * recently this run, the quick context rows (selection, problems, the active terminal, changes),
 * then the kind rows that lead into a level (Files & Folders, Symbols, Git, Terminals, Problems,
 * Chats, GitHub when a remote is on github.com). Typed text: one flat search over files, folders,
 * symbols, chats and kind names, the slow sources within their budget (`partial` past it).
 */
import type { Suggestion } from '@localix-code/contracts'
import * as vscode from 'vscode'

import { selectionLines } from '../commands/selection.ts'
import type { RepoSummary } from '../context/git.ts'
import { countProblems } from '../context/problems.ts'
import { relativePath } from '../workspace-path.ts'
import { withinBudget } from './budget.ts'
import { budgeted, SLOW_BUDGET_MS } from './budgeted.ts'
import type { ContextSnapshot } from './context-rows.ts'
import { contextRows, fileRow, folderRow, foldersOf } from './context-rows.ts'
import type { Found, MentionSources } from './level-types.ts'
import { kindRows, sessionRows } from './level-rows.ts'
import { MENTION_EXCLUDE, mentionGlob } from './mention-glob.ts'
import { rankSuggestions } from './rank-suggestions.ts'
import { findSymbols } from './symbols.ts'

const FILE_LIMIT = 200
const RECENT = 5

/** The open text editors' files, the active one first, each once. */
function openEditorPaths(): readonly string[] {
  const active = vscode.window.activeTextEditor?.document.uri
  const paths = active?.scheme === 'file' ? [active.fsPath] : []
  for (const group of vscode.window.tabGroups.all) {
    for (const tab of group.tabs) {
      if (tab.input instanceof vscode.TabInputText && tab.input.uri.scheme === 'file') {
        paths.push(tab.input.uri.fsPath)
      }
    }
  }
  return [...new Set(paths)]
}

/** The workspace folders on disk. */
export function workspaceRoots(): readonly { readonly name: string; readonly path: string }[] {
  return (vscode.workspace.workspaceFolders ?? [])
    .filter((folder) => folder.uri.scheme === 'file')
    .map((folder) => ({ name: folder.name, path: folder.uri.fsPath }))
}

/** The repositories, waiting no longer than the files do (git may still be activating). */
export async function repositoriesIn(sources: MentionSources): Promise<readonly RepoSummary[]> {
  return (
    (await withinBudget(sources.git.repositories(), SLOW_BUDGET_MS, () => undefined))?.value ?? []
  )
}

function snapshot(sources: MentionSources, repositories: readonly RepoSummary[]): ContextSnapshot {
  const editor = vscode.window.activeTextEditor
  const file = editor?.document.uri.scheme === 'file' ? editor.document.uri.fsPath : null
  const selected = editor !== undefined && file !== null && !editor.selection.isEmpty
  const terminal = vscode.window.activeTerminal
  return {
    selection: selected
      ? { path: file, lines: selectionLines(editor.selection.start, editor.selection.end) }
      : null,
    problems: {
      workspace: countProblems(null),
      active: file === null ? null : { path: file, count: countProblems(file) },
    },
    terminals:
      terminal === undefined
        ? []
        : [{ name: terminal.name, last: sources.terminals.lastCommand(terminal.name) }],
    repositories,
  }
}

async function searchFiles(text: string, token: vscode.CancellationToken): Promise<Suggestion[]> {
  const uris = await vscode.workspace.findFiles(
    mentionGlob(text),
    MENTION_EXCLUDE,
    FILE_LIMIT,
    token,
  )
  const paths = uris.filter((uri) => uri.scheme === 'file').map((uri) => uri.fsPath)
  const folders = workspaceRoots().flatMap((root) => foldersOf(root.path, paths))
  return [
    ...paths.map((path) => fileRow(path, relativePath(path), 'files')),
    ...folders.map((path) => folderRow(path, relativePath(path))),
  ]
}

export async function topLevel(
  text: string,
  sources: MentionSources,
  token: vscode.CancellationToken,
): Promise<Found> {
  const open = openEditorPaths()
  const editors = open.map((path) => fileRow(path, relativePath(path), 'editors'))
  const repositories = await repositoriesIn(sources)
  const context = contextRows(snapshot(sources, repositories))
  const roots = workspaceRoots()
  const kinds = kindRows(
    roots[0]?.path ?? null,
    repositories.some((repo) => repo.github !== null),
  )
  if (text.trim().length === 0) {
    const recent = sources
      .recent()
      .filter((path) => !open.includes(path))
      .slice(0, RECENT)
      .map((path) => fileRow(path, relativePath(path), 'files'))
    const rows = [...editors, ...recent, ...context, ...kinds]
    return { results: rankSuggestions('', rows), crumbs: [], partial: false }
  }
  const chats = sessionRows(
    sources.state().sessions,
    roots.map((root) => root.path),
    Date.now(),
  )
  const [files, symbols] = await Promise.all([
    budgeted('files', (inner) => searchFiles(text, inner), { token, log: sources.log }),
    budgeted('symbols', () => findSymbols(text), { token, log: sources.log }),
  ])
  const rows = [...editors, ...context, ...files.rows, ...symbols.rows, ...chats, ...kinds]
  return { results: rankSuggestions(text, rows), crumbs: [], partial: files.late || symbols.late }
}
