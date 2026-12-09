//! The `@` list of the app's chat: what the window told of the session (its terminal, the
//! project's changes and newest commits) and what localixd finds in the project, built and
//! ordered by the rows every host shares (the runtime's): the context rows, the lead to the
//! commits and that level, the lead to the board's cards and that level, and the files and
//! folders found. A folder is attached, never entered:
//! the app lists no folder's entries.
import type { Crumb, Suggestion } from '@localix-code/contracts'
import {
  boardCrumb,
  boardRow,
  cardRow,
  commitRow,
  commitsRow,
  contextRows,
  encodeScope,
  fileRow,
  filterLevel,
  folderRow,
  parseScope,
  rankSuggestions,
  repoName,
} from '@localix-code/runtime'
import type { ChatWindow } from './window'

/** A path localixd found in the project, from its root. */
export interface FoundFile {
  readonly path: string
  readonly kind: 'file' | 'dir'
}

export interface MentionDeps {
  readonly window: ChatWindow
  /** localixd's search of the project for `query`. */
  readonly search: (query: string) => Promise<readonly FoundFile[]>
  /** The tab's project folder. */
  readonly folder: () => string
}

const joined = (root: string, path: string) => (path.startsWith('/') ? path : `${root.replace(/\/$/, '')}/${path}`)

/** What the window told and localixd found, as rows, before they are ordered. */
function topRows(deps: MentionDeps, found: readonly FoundFile[]): Suggestion[] {
  const sources = deps.window.sources()
  const folder = deps.folder()
  const context = contextRows({
    selection: null,
    problems: { workspace: 0, active: null },
    terminals: sources.terminal === null ? [] : [{ name: sources.terminal, last: null }],
    repositories: sources.changes > 0
      ? [{ folder, name: repoName(folder), working: sources.changes, staged: 0 }]
      : [],
  })
  const commits = sources.commits.length > 0 ? [commitsRow(folder)] : []
  const board = sources.board.cards.length > 0 ? [boardRow(sources.board.cards.length)] : []
  const files = found.map((one) => {
    const path = joined(folder, one.path)
    return one.kind === 'dir' ? { ...folderRow(path, one.path), scope: null } : fileRow(path, one.path, 'files')
  })
  return [...context, ...commits, ...board, ...files]
}

/** The rows and crumbs of level `scope` for what was typed (`text`). */
export async function mentionRows(
  deps: MentionDeps,
  text: string,
  scope: string | null,
): Promise<{ readonly results: readonly Suggestion[]; readonly crumbs: readonly Crumb[] }> {
  const level = parseScope(scope)
  if (level.level === 'commits') {
    const now = Date.now()
    const rows = deps.window.sources().commits.map((commit) =>
      commitRow(level.folder, {
        hash: commit.sha,
        message: commit.subject,
        ...(commit.when === null ? {} : { authorDate: new Date(commit.when * 1000) }),
      }, now))
    return { results: filterLevel(text, rows), crumbs: [{ scope: encodeScope(level), label: 'Commits' }] }
  }
  if (level.level === 'board') {
    const rows = deps.window.sources().board.cards.map(cardRow)
    return { results: filterLevel(text, rows), crumbs: [boardCrumb()] }
  }
  const found = text ? await deps.search(text) : []
  return { results: rankSuggestions(text, topRows(deps, found)), crumbs: [] }
}
