//! What the chat attaches of its session besides files, pure: the project's uncommitted changes,
//! the session's terminal and a commit, as the host tells them (`sources`). Each is a ref of kind
//! `context` (`{kind, source, label, detail, ref}`: `ref` names a commit), a chip named for what
//! it is with its detail quieter beside it. What it holds is asked of the host as the message
//! goes, and sent as an embedded resource at an address of its own, which reads back into the
//! same chip when a chat opens again. The `@` list offers them first, the commits a level of
//! their own.
import { nth } from '../shared/nth'
import { readGit, type Git } from './git-pills'

/** The host's word for a source of the session. */
export type SourceName = 'changes' | 'terminal' | 'commit'

/** A source attached to a prompt, as its chip shows it: `ref` names a commit. */
export interface ContextRef {
  readonly kind: 'context'
  readonly source: SourceName
  readonly label: string
  readonly detail: string
  readonly ref: string | null
}

/** A commit of the project, as the host lists it. */
export interface Commit {
  readonly sha: string
  readonly subject: string
  readonly when: number
}

/** What the host told of the session's sources, each part checked. */
export interface Sources {
  readonly changes: { readonly count: number; readonly folder: string }
  readonly terminal: { readonly title: string } | null
  readonly commits: readonly Commit[]
  readonly git: Git | null
}

/** A row of the `@` list's Context group: a source to attach, or the Commits level. */
export type SourceRow =
  | { readonly kind: 'source'; readonly id: string; readonly name: string; readonly about: string;
      readonly glyph: string; readonly ref: ContextRef }
  | { readonly kind: 'commits'; readonly id: string; readonly name: string; readonly about: string;
      readonly glyph: string }

/** The host's word for each source, the glyph its chip and row draw, and what its text is. */
const known: Readonly<Record<SourceName, { readonly label: string; readonly glyph: string; readonly mime: string }>> = {
  changes: { label: 'Changes', glyph: 'diff', mime: 'text/x-diff' },
  terminal: { label: 'Terminal', glyph: 'terminal', mime: 'text/plain' },
  commit: { label: 'Commit', glyph: 'commit', mime: 'text/x-diff' },
}
const isSource = (word: string): word is SourceName => Object.hasOwn(known, word)

/** What a part of the host's `sources` may hold, each field checked before it is read. */
interface Told {
  readonly changes?: unknown
  readonly terminal?: unknown
  readonly commits?: unknown
  readonly git?: unknown
  readonly count?: unknown
  readonly folder?: unknown
  readonly title?: unknown
  readonly sha?: unknown
  readonly subject?: unknown
  readonly when?: unknown
}
const toldOf = (value: unknown): Told => (typeof value === 'object' && value !== null ? value : {})

const scheme = 'localix-context://'
const shortSha = (sha: string) => sha.slice(0, 7)

/** What the host told (`{changes: {count, folder}, terminal: {title} | null, commits, git}`), each
 *  part checked; nothing told is nothing to attach. `git` is for the pills over the composer. */
export function readSources(data: unknown): Sources {
  const told = toldOf(data)
  const changes = toldOf(told.changes)
  const count = Number(changes.count)
  const folder = typeof changes.folder === 'string' ? changes.folder : ''
  const title = toldOf(told.terminal).title
  const commits: Commit[] = []
  if (Array.isArray(told.commits)) {
    for (const each of told.commits) {
      const commit = toldOf(each)
      if (typeof commit.sha === 'string' && commit.sha.length >= 4) {
        commits.push({ sha: commit.sha, subject: String(commit.subject ?? ''), when: Number(commit.when) || 0 })
      }
    }
  }
  return {
    changes: { count: Number.isFinite(count) && count > 0 ? Math.floor(count) : 0, folder },
    terminal: typeof title === 'string' ? { title } : null,
    commits,
    git: readGit(told.git),
  }
}

/** Source `source` as a chip's ref (a commit's from `commit`), or null where there is none. */
export function sourceRef(source: SourceName, sources: Sources, commit: Commit | null = null): ContextRef | null {
  if (source === 'changes' && sources.changes.count > 0) {
    return { kind: 'context', source, label: known.changes.label, detail: sources.changes.folder, ref: null }
  }
  if (source === 'terminal' && sources.terminal) {
    return { kind: 'context', source, label: known.terminal.label, detail: sources.terminal.title, ref: null }
  }
  if (source === 'commit' && commit?.sha) return commitRef(commit)
  return null
}

/** A commit as a chip's ref: its short name, its subject beside it. */
const commitRef = (commit: Commit): ContextRef =>
  ({ kind: 'context', source: 'commit', label: shortSha(commit.sha), detail: commit.subject, ref: commit.sha })

/** The line glyph a source's chip and row draw. */
export const sourceGlyph = (source: string): string => (isSource(source) ? known[source].glyph : 'file')

/** What a source's text is: a diff for the changes and a commit, plain text for a terminal. */
export const sourceMime = (source: string): string => (isSource(source) ? known[source].mime : 'text/plain')

/** A source's address in a message: `localix-context://<source>/<ref, else detail>`, the detail
 *  beside a ref (a commit's subject) so the chip reads back whole. */
export function contextUri(ref: ContextRef): string {
  const at = encodeURIComponent(ref.ref ?? ref.detail ?? '')
  const detail = ref.ref && ref.detail ? `?detail=${encodeURIComponent(ref.detail)}` : ''
  return `${scheme}${ref.source}/${at}${detail}`
}

/** The chip a source's address names, or null for any other address. */
export function contextOf(uri: unknown): ContextRef | null {
  const found = typeof uri === 'string' && /^localix-context:\/\/([a-z]+)\/([^?#]*)(?:\?detail=([^#]*))?$/.exec(uri)
  if (!found) return null
  const source = nth(found, 1)
  if (!isSource(source)) return null
  let at: string, detail: string | null
  try {
    at = decodeURIComponent(nth(found, 2))
    detail = found[3] === undefined ? null : decodeURIComponent(found[3])
  } catch { return null }
  if (source === 'commit') return { kind: 'context', source, label: shortSha(at), detail: detail ?? '', ref: at }
  return { kind: 'context', source, label: known[source].label, detail: at, ref: null }
}

/** Whether `name` holds the letters of `query` in order, case aside. */
function fits(name: string, query: string): boolean {
  let from = 0
  for (const letter of query.toLowerCase()) {
    from = name.toLowerCase().indexOf(letter, from) + 1
    if (!from) return false
  }
  return true
}

/** The `@` list's first rows, its Context group: Changes and Terminal where there are, and the
 *  Commits level; narrowed by `query`, and none for a query that names a path. */
export function sourceRows(sources: Sources, query: string): SourceRow[] {
  if (query.includes('/')) return []
  const offered: readonly SourceName[] = ['changes', 'terminal']
  const rows: SourceRow[] = offered.map((source) => sourceRef(source, sources))
    .filter((ref): ref is ContextRef => Boolean(ref))
    .map((ref) => ({ kind: 'source', id: `source:${ref.source}`, name: ref.label, about: ref.detail,
      glyph: sourceGlyph(ref.source), ref }))
  if (sources.commits.length) rows.push({ kind: 'commits', id: 'commits', name: 'Commits', about: '', glyph: 'commit' })
  return rows.filter((row) => fits(row.name, query))
}

/** The Commits level's rows: each commit by its subject, its short name beside it; narrowed by
 *  `query` against either. */
export function commitRows(sources: Sources, query: string): SourceRow[] {
  return sources.commits.filter((commit) => fits(commit.subject, query) || commit.sha.startsWith(query.toLowerCase()))
    .map((commit) => {
      const ref = commitRef(commit)
      return { kind: 'source', id: `commit:${commit.sha}`, name: commit.subject || ref.label, about: ref.label,
        glyph: 'commit', ref }
    })
}
