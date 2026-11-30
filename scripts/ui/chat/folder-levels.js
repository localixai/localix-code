//! The `@` list's levels, pure. At the top the list is the project's search; a folder opened is a
//! level of its own, its entries listed and narrowed by what is typed after the `@`. The levels
//! are the folders opened, each a path from the session's folder; the crumbs over the list are
//! `@` and each folder's name, every one a way back to its level, the last the level shown. A
//! key on a row: Return, Tab or a click attaches a file; on a folder, → and Return open it, Tab
//! attaches it whole. The commits are a level too (`COMMITS`), opened by any key; a source the
//! list offers (the changes, the terminal, a commit) is attached by any key.

/** The level of the project's commits: no path, as no path holds a NUL. */
export const COMMITS = '\u0000commits'

/** The levels after a move: `open` a folder, `back` one, `jump` to a level (-1: the top), `reset`. */
export function moveLevels(levels, move) {
  if (move.type === 'open') return [...levels, move.path.replace(/\/+$/, '')]
  if (move.type === 'back') return levels.slice(0, -1)
  if (move.type === 'jump') return levels.slice(0, Math.max(0, move.at + 1))
  return []
}

/** The crumbs over the list: `@`, then each folder opened by its last name; `at` its level. */
export function crumbsOf(levels) {
  return [{ label: '@', at: -1 },
    ...levels.map((path, at) => ({ label: path === COMMITS ? 'Commits' : path.split('/').at(-1), at }))]
}

/** What a key does to a row: `attach` it, `open` its level, or nothing. `key` is the key's name. */
export function rowAction(row, key) {
  const level = row.kind === 'dir' || row.kind === 'commits'
  if (key === 'ArrowRight') return level ? 'open' : null
  if (row.kind === 'commits') return 'open'
  if (key === 'Tab' || !level) return 'attach'
  return 'open'
}

/** The bold parts of `name` for `query`: the run it holds, else its letters in order; else none.
 *  Each part `[text, bold]`. What follows the query's last `/` is matched, as a name is. */
export function marks(name, query) {
  const wanted = query.slice(query.lastIndexOf('/') + 1).toLowerCase()
  if (!wanted) return [[name, false]]
  const lower = name.toLowerCase()
  const run = lower.indexOf(wanted)
  const bold = new Set()
  if (run >= 0) for (let i = run; i < run + wanted.length; i++) bold.add(i)
  else {
    let from = 0
    for (const letter of wanted) {
      const at = lower.indexOf(letter, from)
      if (at < 0) return [[name, false]]
      bold.add(at)
      from = at + 1
    }
  }
  const parts = []
  for (let i = 0; i < name.length; i++) {
    const on = bold.has(i)
    if (parts.at(-1)?.[1] === on) parts.at(-1)[0] += name[i]
    else parts.push([name[i], on])
  }
  return parts
}

/** A search's or a folder's entry as a row: its name, its folder, the path from the session's
 *  folder and whether it is a folder (`dir`). */
export function rowOf(path, kind) {
  const cut = path.lastIndexOf('/')
  return { name: path.slice(cut + 1), about: cut > 0 ? path.slice(0, cut) : '', path, kind: kind === 'dir' ? 'dir' : 'file' }
}

/** A folder's entries narrowed by `query` (its letters in order, case aside), folders first as
 *  the host lists them, at most `limit`. Links and other kinds are left out; the crumbs say the
 *  folder, so a row does not. */
export function levelRows(folder, entries, query, limit = 200) {
  const wanted = query.toLowerCase()
  const fits = (name) => {
    let from = 0
    for (const letter of wanted) {
      from = name.toLowerCase().indexOf(letter, from) + 1
      if (!from) return false
    }
    return true
  }
  return entries.filter((entry) => (entry.kind === 'dir' || entry.kind === 'file') && fits(entry.name))
    .slice(0, limit).map((entry) => ({ ...rowOf(folder ? `${folder}/${entry.name}` : entry.name, entry.kind), about: '' }))
}
