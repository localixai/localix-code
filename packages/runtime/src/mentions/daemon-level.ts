/**
 * The `@` list of a host whose chat's folder is where localixd runs (the phone, the browser): with nothing typed, the chat's folder as it lies (folders
 * first, each attaching and leading in, as the editor's folder level); a folder's level lists that
 * folder, typed text filtering it, with crumbs from the chat's folder down; typed text at the top
 * is searched for in the whole folder (`files/search`) and ranked as every host ranks it. The
 * board's row (`@ › Board`) leads to localixd's tasks of the folder (`board-level.ts`), and where
 * the window has web pages open, the pages' row (`@ › Pages`) to them (`page-rows.ts`). The rows
 * and crumbs are the runtime's, shared with the editor.
 */
import type { FilesListResult } from '@localix-ai/localixd-sdk'
import type { Crumb, Suggestion } from '@localix-code/contracts'

import type { Request } from '../daemon-files.ts'
import { leadsTo } from '../entry-kind.ts'
import { kindOf } from '../project-files.ts'
import { boardCards, boardTop } from './board-level.ts'
import { boardCrumb } from './board-rows.ts'
import { fileRow, folderRow } from './context-rows.ts'
import type { DirEntry } from './dir-level.ts'
import { dirCrumbs, dirRows, joinPath } from './dir-level.ts'
import type { OpenPages } from './page-rows.ts'
import { pageRows, pagesCrumb, pagesTop } from './page-rows.ts'
import { basename, trimmed } from './paths.ts'
import { filterLevel, rankSuggestions } from './rank-suggestions.ts'
import { parseScope } from './scope.ts'

export interface MentionLevel {
  readonly results: readonly Suggestion[]
  /** Empty at the top. */
  readonly crumbs: readonly Crumb[]
}

/** As many entries of one folder as the editor shows. */
const MAX_ENTRIES = 300

/** The row of what `files/search` found, by its kind; one of a kind not known here has none. */
const FOUND_ROWS: Readonly<
  Record<string, ((path: string, relative: string) => Suggestion) | undefined>
> = {
  dir: folderRow,
  file: (path, relative) => fileRow(path, relative, 'files'),
}

/** A `files/list` entry the `@` list can hold: a folder or a file, a link being what it leads to
 *  (one that leads nowhere is attached as a file). */
const LISTED: Readonly<Record<string, boolean | undefined>> = {
  dir: true,
  file: false,
  link: false,
}

const entriesOf = ({ entries }: FilesListResult): readonly DirEntry[] =>
  entries.flatMap((entry) => {
    const folder = LISTED[leadsTo(entry)]
    return folder === undefined ? [] : [{ name: entry.name, folder }]
  })

/** `path` as localixd reads a folder: under the chat's folder when inside it, else as a root. */
function placeOf(folder: string, path: string): { readonly root: string; readonly path: string } {
  const root = trimmed(folder)
  const at = trimmed(path)
  if (at === root) return { root, path: '' }
  return at.startsWith(`${root}/`)
    ? { root, path: at.slice(root.length + 1) }
    : { root: at, path: '' }
}

/** The listing of `path`: one that a link leads out of the chat's folder to is refused as a path
 *  under it, so it is read as any folder outside is, by its own root, where the daemon lets it. */
async function listed(request: Request, folder: string, path: string): Promise<FilesListResult> {
  const place = placeOf(folder, path)
  try {
    return await request('_ai.localix/files/list', place)
  } catch (error) {
    if (place.path === '' || kindOf(error) !== 'outside') throw error
    return request('_ai.localix/files/list', { root: trimmed(path), path: '' })
  }
}

async function folderLevel(
  request: Request,
  folder: string,
  path: string,
  text: string,
): Promise<readonly Suggestion[]> {
  const answer = await listed(request, folder, path)
  return filterLevel(text, dirRows(trimmed(path), entriesOf(answer))).slice(0, MAX_ENTRIES)
}

/** What localixd finds of `text` in the whole folder. */
async function found(request: Request, folder: string, text: string) {
  const { matches } = await request('_ai.localix/files/search', {
    root: folder,
    query: text,
    limit: 30,
  })
  return matches.flatMap(
    ({ path, kind }) =>
      FOUND_ROWS[kind]?.(path.startsWith('/') ? path : joinPath(folder, path), path) ?? [],
  )
}

async function searched({ request, pages, own }: MentionFrom, folder: string, text: string) {
  const [rows, board] = await Promise.all([
    own?.(text) ?? found(request, folder, text),
    boardTop(request, folder),
  ])
  return rankSuggestions(text, [...board, ...pagesTop(pages), ...rows])
}

/** The host's rows for what is typed at the top; they are ranked here as every row is. */
export type OwnRows = (text: string) => readonly Suggestion[]

/** Where the `@` rows come from: localixd, and the window's open pages where it has any. */
export interface MentionFrom {
  readonly request: Request
  readonly pages?: OpenPages
  /** The top of the list as the host knows its folder itself (a vault's notes, by their other
   *  names too), in place of localixd's listing and search of it. */
  readonly own?: OwnRows
}

/** The `@` rows for `text` at `scope` (null: the top), the chat's folder being `folder`. */
export async function mentionLevel(
  from: MentionFrom,
  folder: string,
  text: string,
  scope: string | null,
): Promise<MentionLevel> {
  const { request, pages, own } = from
  const level = parseScope(scope)
  if (level.level === 'dir') {
    const root = trimmed(folder)
    return {
      results: await folderLevel(request, folder, level.path, text),
      crumbs: dirCrumbs(level.path, [{ name: basename(root) || root, path: root }]),
    }
  }
  if (level.level === 'board') {
    return { results: filterLevel(text, await boardCards(request, folder)), crumbs: [boardCrumb()] }
  }
  if (level.level === 'pages') {
    return { results: filterLevel(text, pageRows(pages)), crumbs: [pagesCrumb()] }
  }
  if (text === '') {
    const [board, entries] = await Promise.all([
      boardTop(request, folder),
      own?.('') ?? folderLevel(request, folder, folder, ''),
    ])
    return { results: [...board, ...pagesTop(pages), ...entries], crumbs: [] }
  }
  return { results: await searched(from, folder, text), crumbs: [] }
}
