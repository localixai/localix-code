/**
 * What the model picker's list shows for its tab and query: on a harness tab its models under
 * their providers' names (when they carry a `Provider/` prefix); on the Favourites tab the starred
 * models in the order starred; and with a query, the matches from every harness, each with its
 * provider's or harness's name as a dim suffix. `models` is the list in reading order, the keys
 * move along it. Pure.
 */
import type { Catalog, ModelEntry } from './model-catalog.ts'

/** The rail's first tab. */
export const FAVOURITES = 'favourites'

interface ModelRow {
  readonly entry: ModelEntry
  /** Where it comes from, when the list mixes harnesses; null on a harness's own tab. */
  readonly suffix: string | null
}

interface RowGroup {
  readonly name: string | null
  readonly rows: readonly ModelRow[]
}

export interface ModelRows {
  readonly groups: readonly RowGroup[]
  readonly models: readonly ModelEntry[]
}

/** Where a row comes from, in a mixed list: its provider when it names one, else its harness. */
const origin = (entry: ModelEntry): string => entry.provider ?? entry.tab.name

const mixed = (entries: readonly ModelEntry[]): ModelRows => ({
  groups:
    entries.length > 0
      ? [{ name: null, rows: entries.map((entry) => ({ entry, suffix: origin(entry) })) }]
      : [],
  models: entries,
})

/** One harness's models, grouped by provider in the order each first appears. */
function byProvider(entries: readonly ModelEntry[]): ModelRows {
  const groups: { name: string | null; rows: ModelRow[] }[] = []
  for (const entry of entries) {
    const name = entry.provider
    const group = groups.find((each) => each.name === name)
    const row = { entry, suffix: null }
    if (group) group.rows.push(row)
    else groups.push({ name, rows: [row] })
  }
  return { groups, models: groups.flatMap((group) => group.rows.map((row) => row.entry)) }
}

const haystack = (entry: ModelEntry): string =>
  [entry.name, entry.provider ?? '', entry.tab.name, entry.value, entry.description ?? '']
    .join(' ')
    .toLowerCase()

/** The entries holding every word of the query, names that start with it first. */
function searchModels(entries: readonly ModelEntry[], query: string): readonly ModelEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return entries
  const found = entries.filter((entry) => words.every((word) => haystack(entry).includes(word)))
  const lead = words.join(' ')
  const starts = (entry: ModelEntry) => (entry.name.toLowerCase().startsWith(lead) ? 0 : 1)
  return found
    .map((entry, index) => ({ entry, index }))
    .toSorted((a, b) => starts(a.entry) - starts(b.entry) || a.index - b.index)
    .map((each) => each.entry)
}

export function rowsFor(
  catalog: Catalog,
  tab: string,
  query: string,
  favourites: readonly string[],
): ModelRows {
  if (query.trim() !== '') return mixed(searchModels(catalog.entries, query))
  if (tab === FAVOURITES) {
    const starred = favourites.flatMap((value) => catalog.entries.filter((e) => e.value === value))
    return mixed(starred)
  }
  return byProvider(catalog.entries.filter((entry) => entry.tab.id === tab))
}
