/**
 * The `@` list of a host whose chat's folder is where localixd runs (the phone, the browser): with nothing typed, the chat's folder as it lies (folders
 * first, each attaching and leading in, as the editor's folder level); a folder's level lists that
 * folder, typed text filtering it, with crumbs from the chat's folder down; typed text at the top
 * is searched for in the whole folder (`files/search`) and ranked as every host ranks it. The
 * board's row (`@ › Board`) leads to localixd's tasks of the folder (`board-level.ts`), and where
 * the window has web pages open, the pages' row (`@ › Pages`) to them (`page-rows.ts`). The rows
 * and crumbs are the runtime's, shared with the editor.
 */
import type { Crumb, Suggestion } from '@localix-code/contracts'
import type { Request } from '../daemon-files.ts'
import { boardCards, boardTop } from './board-level.ts'
import { boardCrumb } from './board-rows.ts'
import { fileRow, folderRow } from './context-rows.ts'
import type { DirEntry } from './dir-level.ts'
import { dirCrumbs, dirRows, joinPath } from './dir-level.ts'
import type { OpenPages } from './page-rows.ts'
import { pageRows, pagesCrumb, pagesTop } from './page-rows.ts'
import { basename } from './paths.ts'
import { filterLevel, rankSuggestions } from './rank-suggestions.ts'
import { parseScope } from './scope.ts'

export interface MentionLevel {
  readonly results: readonly Suggestion[]
  /** Empty at the top. */
  readonly crumbs: readonly Crumb[]
}

/** As many entries of one folder as the editor shows. */
const MAX_ENTRIES = 300

/** What `files/search` finds: a file or a folder, by its path from the root. */
const FOUND_KINDS = ['file', 'dir'] as const
type FoundKind = (typeof FOUND_KINDS)[number]
const KNOWN: ReadonlySet<unknown> = new Set(FOUND_KINDS)

interface Found {
  readonly path: string
  readonly kind: FoundKind
}

const isFound = (value: unknown): value is Found =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Found).path === 'string' &&
  KNOWN.has((value as Found).kind)

const FOUND_ROWS: Readonly<Record<FoundKind, (path: string, relative: string) => Suggestion>> = {
  dir: (path, relative) => folderRow(path, relative),
  file: (path, relative) => fileRow(path, relative, 'files'),
}

/** A `files/list` entry the `@` list can hold: a folder, a file or a link (attached as a file). */
const LISTED: Readonly<Record<string, boolean | undefined>> = {
  dir: true,
  file: false,
  link: false,
}

function entriesOf(answer: unknown): readonly DirEntry[] {
  const read = typeof answer === 'object' && answer !== null ? answer : {}
  const entries = (read as { readonly entries?: unknown }).entries
  if (!Array.isArray(entries)) return []
  return entries.flatMap((entry: unknown): DirEntry[] => {
    const { name, kind } = (entry ?? {}) as { readonly name?: unknown; readonly kind?: unknown }
    const folder = typeof kind === 'string' ? LISTED[kind] : undefined
    return typeof name === 'string' && folder !== undefined ? [{ name, folder }] : []
  })
}

const trimmed = (path: string): string => (path.length > 1 ? path.replace(/[\\/]+$/, '') : path)

/** `path` as localixd reads a folder: under the chat's folder when inside it, else as a root. */
function placeOf(folder: string, path: string): { readonly root: string; readonly path: string } {
  const root = trimmed(folder)
  const at = trimmed(path)
  if (at === root) return { root, path: '' }
  return at.startsWith(`${root}/`)
    ? { root, path: at.slice(root.length + 1) }
    : { root: at, path: '' }
}

async function folderLevel(
  request: Request,
  folder: string,
  path: string,
  text: string,
): Promise<readonly Suggestion[]> {
  const answer = await request('_ai.localix/files/list', placeOf(folder, path))
  return filterLevel(text, dirRows(trimmed(path), entriesOf(answer))).slice(0, MAX_ENTRIES)
}

async function searched(request: Request, folder: string, text: string, pages?: OpenPages) {
  const [found, board] = await Promise.all([
    request('_ai.localix/files/search', { root: folder, query: text, limit: 30 }),
    boardTop(request, folder),
  ])
  const matches = (found as { readonly matches?: unknown }).matches
  const rows = (Array.isArray(matches) ? matches.filter(isFound) : []).map((one) =>
    FOUND_ROWS[one.kind](
      one.path.startsWith('/') ? one.path : joinPath(folder, one.path),
      one.path,
    ),
  )
  return rankSuggestions(text, [...board, ...pagesTop(pages), ...rows])
}

/** Where the `@` rows come from: localixd, and the window's open pages where it has any. */
export interface MentionFrom {
  readonly request: Request
  readonly pages?: OpenPages
}

/** The `@` rows for `text` at `scope` (null: the top), the chat's folder being `folder`. */
export async function mentionLevel(
  from: MentionFrom,
  folder: string,
  text: string,
  scope: string | null,
): Promise<MentionLevel> {
  const { request, pages } = from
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
      folderLevel(request, folder, folder, ''),
    ])
    return { results: [...board, ...pagesTop(pages), ...entries], crumbs: [] }
  }
  return { results: await searched(request, folder, text, pages), crumbs: [] }
}
