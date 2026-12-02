/**
 * The `@` list's plainer levels: a folder's entries (typed text filters them; the crumbs are the
 * path from the workspace folder), symbols (the workspace's for typed text, else the active
 * editor's), the terminals with their last commands, the problems (all, then per file) and the
 * chats (this workspace's first).
 */
import { dirname } from 'node:path'

import type { Crumb } from '@localix-code/contracts'
import * as vscode from 'vscode'

import { relativePath } from '../workspace-path.ts'
import { budgeted } from './budgeted.ts'
import { terminalRow } from './context-rows.ts'
import type { Levels } from './level-types.ts'
import type { Entry } from './level-rows.ts'
import { dirCrumbs, dirRows, problemLevelRows, sessionRows } from './level-rows.ts'
import { filterLevel } from './rank-suggestions.ts'
import { encodeScope } from './scope.ts'
import { activeDocumentSymbols, findSymbols } from './symbols.ts'
import { workspaceRoots } from './top-level.ts'

const MAX_ENTRIES = 300

const crumb = (
  level: 'symbols' | 'terminals' | 'problems' | 'sessions',
  label: string,
): Crumb[] => [{ scope: encodeScope({ level }), label }]

async function entries(path: string): Promise<readonly Entry[]> {
  const listed = await vscode.workspace.fs.readDirectory(vscode.Uri.file(path))
  return listed.map(([name, type]) => ({ name, folder: (type & vscode.FileType.Directory) !== 0 }))
}

export const simpleLevels: Pick<Levels, 'dir' | 'symbols' | 'terminals' | 'problems' | 'sessions'> =
  {
    dir: async ({ scope, text }) => ({
      results: filterLevel(text, dirRows(scope.path, await entries(scope.path))).slice(
        0,
        MAX_ENTRIES,
      ),
      crumbs: dirCrumbs(scope.path, workspaceRoots()),
      partial: false,
    }),
    symbols: async ({ text, sources, token }) => {
      if (text.trim().length === 0) {
        return {
          results: await activeDocumentSymbols(),
          crumbs: crumb('symbols', 'Symbols'),
          partial: false,
        }
      }
      const found = await budgeted('symbols', () => findSymbols(text), { token, log: sources.log })
      return { results: found.rows, crumbs: crumb('symbols', 'Symbols'), partial: found.late }
    },
    terminals: async ({ text, sources }) => ({
      results: filterLevel(
        text,
        vscode.window.terminals.map((terminal) =>
          terminalRow(terminal.name, sources.terminals.lastCommand(terminal.name)),
        ),
      ),
      crumbs: crumb('terminals', 'Terminals'),
      partial: false,
    }),
    problems: async ({ text }) => {
      const all = vscode.languages.getDiagnostics()
      const files = all.map(([uri, list]) => {
        const folder = dirname(relativePath(uri.fsPath))
        return { path: uri.fsPath, count: list.length, where: folder === '.' ? '' : folder }
      })
      const workspace = files.reduce((sum, file) => sum + file.count, 0)
      return {
        results: filterLevel(text, problemLevelRows(workspace, files)),
        crumbs: crumb('problems', 'Problems'),
        partial: false,
      }
    },
    sessions: async ({ text, sources }) => {
      const roots = workspaceRoots().map((root) => root.path)
      const rows = sessionRows(sources.state().sessions, roots, Date.now())
      return {
        results: filterLevel(text, rows),
        crumbs: crumb('sessions', 'Chats'),
        partial: false,
      }
    },
  }
