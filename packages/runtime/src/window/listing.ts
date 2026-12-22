/**
 * What changed in the window since an agent last listed it, worded as the app's own listing is:
 * the last listing is kept under a version, and an agent that gives that version back with
 * `since` reads only the entries that are new or changed and the tabs that closed, so looking
 * again costs a line or two. An entry with no key is a note (nothing open yet), never a tab.
 */

/** One line of a listing, under the section it is in. */
export interface Entry {
  readonly section: string
  readonly key: string
  readonly line: string
}

interface Looked {
  readonly version: number
  readonly entries: readonly Entry[]
}

const same = (a: Entry, b: Entry) => a.section === b.section && a.key === b.key && a.line === b.line

const alike = (a: readonly Entry[], b: readonly Entry[]) =>
  a.length === b.length && a.every((entry, at) => b[at] !== undefined && same(entry, b[at]))

/** Entries under their section headings, in their order. */
function grouped(entries: readonly Entry[]): string[] {
  const out: string[] = []
  let section: string | null = null
  for (const entry of entries) {
    if (section !== entry.section && entry.section !== '') out.push(entry.section)
    section = entry.section
    out.push(entry.line)
  }
  return out
}

function changes(old: readonly Entry[], now: readonly Entry[], since: number, version: number) {
  if (alike(old, now)) return `Nothing changed since version ${since}.`
  const out = [`Since version ${since}, now ${version}:`]
  out.push(...grouped(now.filter((entry) => !old.some((was) => same(was, entry)))))
  const closed = old
    .filter((was) => was.key !== '' && now.every((entry) => entry.key !== was.key))
    .map((was) => was.key)
  if (closed.length > 0) out.push(`Closed: ${closed.join(', ')}`)
  return out.join('\n')
}

/** A window's last listing: the agents of one window share it. */
export class Listing {
  private last: Looked | null = null

  /** `entries` as an agent reads them: whole, or what changed when `since` is the last version. */
  answer(entries: readonly Entry[], since: number | null): string {
    const old = this.last
    const version = old === null ? 1 : alike(old.entries, entries) ? old.version : old.version + 1
    this.last = { version, entries }
    return old !== null && old.version === since
      ? changes(old.entries, entries, old.version, version)
      : `${grouped(entries).join('\n')}\nVersion ${version}.`
  }
}
