/**
 * What the model picker's list shows for its tab and query: on a harness tab its models under
 * their providers' names (when it says them), or one provider's alone when one is chosen
 * (`providersOf` lists them with their counts); on the Favourites tab the starred
 * models in the order starred; and with a query, the matches from every harness, each with its
 * harness's name, and its provider's, as a dim suffix. `models` is the list in reading order, the keys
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

/** Where a row comes from, in a mixed list: its harness, then its provider when it names one, as
 *  two harnesses may offer the same model of the same provider. */
const origin = ({ tab, provider }: ModelEntry): string =>
  provider === null || provider === tab.name ? tab.name : `${tab.name} · ${provider}`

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

/** A harness tab's rows narrowed to one provider's; all of them when none is chosen. */
export function onlyProvider(rows: ModelRows, provider: string | null): ModelRows {
  if (provider === null) return rows
  const groups = rows.groups.filter((group) => group.name === provider)
  return { groups, models: groups.flatMap((group) => group.rows.map((row) => row.entry)) }
}

export interface ProviderCount {
  readonly name: string
  readonly count: number
}

/**
 * A harness tab's providers in the order each first appears, with how many models each serves;
 * none when its models come from one provider or say none, as there is nothing to choose then.
 */
export function providersOf(catalog: Catalog, tab: string): readonly ProviderCount[] {
  const counts = new Map<string, number>()
  for (const entry of catalog.entries) {
    if (entry.tab.id !== tab || entry.provider === null) continue
    counts.set(entry.provider, (counts.get(entry.provider) ?? 0) + 1)
  }
  if (counts.size < 2) return []
  return [...counts].map(([name, count]) => ({ name, count }))
}

/** How many models each tab offers, by its id. */
export function countsOf(catalog: Catalog): ReadonlyMap<string, number> {
  const counts = new Map<string, number>()
  for (const entry of catalog.entries) counts.set(entry.tab.id, (counts.get(entry.tab.id) ?? 0) + 1)
  return counts
}
