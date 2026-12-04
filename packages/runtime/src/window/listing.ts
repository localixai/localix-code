/**
 * What changed in the window since an agent last listed it, worded as the app's own listing is:
 * each caller's last listing is kept under a version, and a caller that gives that version back
 * with `since` reads only the entries that are new or changed and the tabs that closed, so looking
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

/** The most callers remembered at once; past it all are forgotten and list whole again. */
const MOST = 256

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

/** Every caller's last listing, by caller. */
export class Listings {
  private readonly looked = new Map<string, Looked>()

  /** `entries` as `caller` reads them: whole, or what changed when `since` is its last version. */
  answer(caller: string, entries: readonly Entry[], since: number | null): string {
    const old = this.looked.get(caller)
    const version =
      old === undefined ? 1 : alike(old.entries, entries) ? old.version : old.version + 1
    const text =
      old !== undefined && old.version === since
        ? changes(old.entries, entries, old.version, version)
        : `${grouped(entries).join('\n')}\nVersion ${version}.`
    if (this.looked.size >= MOST && !this.looked.has(caller)) this.looked.clear()
    this.looked.set(caller, { version, entries })
    return text
  }
}
