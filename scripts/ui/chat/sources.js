//! What the chat attaches of its session besides files, pure: the project's uncommitted changes,
//! the session's terminal and a commit, as the host tells them (`sources`). Each is a ref of kind
//! `context` (`{kind, source, label, detail, ref}`: `ref` names a commit), a chip named for what
//! it is with its detail quieter beside it. What it holds is asked of the host as the message
//! goes, and sent as an embedded resource at an address of its own, which reads back into the
//! same chip when a chat opens again. The `@` list offers them first, the commits a level of
//! their own.

/** The host's word for each source, the glyph its chip and row draw, and what its text is. */
const known = {
  changes: { label: 'Changes', glyph: 'diff', mime: 'text/x-diff' },
  terminal: { label: 'Terminal', glyph: 'terminal', mime: 'text/plain' },
  commit: { label: 'Commit', glyph: 'commit', mime: 'text/x-diff' },
}
import { readGit } from './git-pills'

const scheme = 'localix-context://'
const shortSha = (sha) => sha.slice(0, 7)

/** What the host told (`{changes: {count, folder}, terminal: {title} | null, commits, git}`), each
 *  part checked; nothing told is nothing to attach. `git` is for the pills over the composer. */
export function readSources(data) {
  const count = Number(data?.changes?.count)
  const folder = typeof data?.changes?.folder === 'string' ? data.changes.folder : ''
  const title = data?.terminal?.title
  const commits = Array.isArray(data?.commits) ? data.commits.filter((commit) =>
    typeof commit?.sha === 'string' && commit.sha.length >= 4) : []
  return {
    changes: { count: Number.isFinite(count) && count > 0 ? Math.floor(count) : 0, folder },
    terminal: typeof title === 'string' ? { title } : null,
    commits: commits.map((commit) => ({ sha: commit.sha, subject: String(commit.subject ?? ''),
      when: Number(commit.when) || 0 })),
    git: readGit(data?.git),
  }
}

/** Source `source` as a chip's ref (a commit's from `commit`), or null where there is none. */
export function sourceRef(source, sources, commit = null) {
  if (source === 'changes' && sources.changes.count > 0) {
    return { kind: 'context', source, label: known.changes.label, detail: sources.changes.folder, ref: null }
  }
  if (source === 'terminal' && sources.terminal) {
    return { kind: 'context', source, label: known.terminal.label, detail: sources.terminal.title, ref: null }
  }
  if (source === 'commit' && commit?.sha) {
    return { kind: 'context', source, label: shortSha(commit.sha), detail: commit.subject, ref: commit.sha }
  }
  return null
}

/** The line glyph a source's chip and row draw. */
export const sourceGlyph = (source) => known[source]?.glyph ?? 'file'

/** What a source's text is: a diff for the changes and a commit, plain text for a terminal. */
export const sourceMime = (source) => known[source]?.mime ?? 'text/plain'

/** A source's address in a message: `localix-context://<source>/<ref, else detail>`, the detail
 *  beside a ref (a commit's subject) so the chip reads back whole. */
export function contextUri(ref) {
  const at = encodeURIComponent(ref.ref ?? ref.detail ?? '')
  const detail = ref.ref && ref.detail ? `?detail=${encodeURIComponent(ref.detail)}` : ''
  return `${scheme}${ref.source}/${at}${detail}`
}

/** The chip a source's address names, or null for any other address. */
export function contextOf(uri) {
  const found = typeof uri === 'string' && /^localix-context:\/\/([a-z]+)\/([^?#]*)(?:\?detail=([^#]*))?$/.exec(uri)
  if (!found || !known[found[1]]) return null
  let at, detail
  try {
    at = decodeURIComponent(found[2])
    detail = found[3] === undefined ? null : decodeURIComponent(found[3])
  } catch { return null }
  const source = found[1]
  if (source === 'commit') return { kind: 'context', source, label: shortSha(at), detail: detail ?? '', ref: at }
  return { kind: 'context', source, label: known[source].label, detail: at, ref: null }
}

/** Whether `name` holds the letters of `query` in order, case aside. */
function fits(name, query) {
  let from = 0
  for (const letter of query.toLowerCase()) {
    from = name.toLowerCase().indexOf(letter, from) + 1
    if (!from) return false
  }
  return true
}

/** The `@` list's first rows, its Context group: Changes and Terminal where there are, and the
 *  Commits level; narrowed by `query`, and none for a query that names a path. */
export function sourceRows(sources, query) {
  if (query.includes('/')) return []
  const rows = ['changes', 'terminal'].map((source) => sourceRef(source, sources)).filter(Boolean)
    .map((ref) => ({ kind: 'source', id: `source:${ref.source}`, name: ref.label, about: ref.detail,
      glyph: sourceGlyph(ref.source), ref }))
  if (sources.commits.length) rows.push({ kind: 'commits', id: 'commits', name: 'Commits', about: '', glyph: 'commit' })
  return rows.filter((row) => fits(row.name, query))
}

/** The Commits level's rows: each commit by its subject, its short name beside it; narrowed by
 *  `query` against either. */
export function commitRows(sources, query) {
  return sources.commits.filter((commit) => fits(commit.subject, query) || commit.sha.startsWith(query.toLowerCase()))
    .map((commit) => {
      const ref = sourceRef('commit', sources, commit)
      return { kind: 'source', id: `commit:${commit.sha}`, name: commit.subject || ref.label, about: ref.label,
        glyph: 'commit', ref }
    })
}
