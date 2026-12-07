/**
 * The model picker in a chat that has started: from its first turn a chat keeps its agent, and
 * its select offers that agent's models alone. Every other agent's models come from the new
 * chat's select, which offers them all; picking one of them starts a new chat with it
 * (`session.new` with the model, the folder the chat's own), the chat itself staying as it is.
 * Pure.
 */
import type { HarnessView, OptionView } from '@localix-code/contracts'

import type { Catalog } from './model-catalog.ts'
import { catalogOf } from './model-catalog.ts'

/** The tabs whose models start a new chat, and the new chat's model option they are values of. */
export interface Fresh {
  readonly tabs: ReadonlySet<string>
  readonly option: string
}

/**
 * The catalog with the models of every tab it has none for, taken from the new chat's select
 * (`draft`), on the tabs the rail draws; `fresh` names those tabs, null when none was filled.
 */
export function withElsewhere(
  catalog: Catalog,
  draft: OptionView | null,
  harnesses: readonly HarnessView[],
): { readonly catalog: Catalog; readonly fresh: Fresh | null } {
  if (draft === null) return { catalog, fresh: null }
  const has = new Set(catalog.entries.map((entry) => entry.tab.id))
  const empty = new Map(catalog.tabs.filter((tab) => !has.has(tab.id)).map((tab) => [tab.id, tab]))
  const added = catalogOf(draft, harnesses, null).entries.flatMap((entry) => {
    const tab = empty.get(entry.tab.id)
    return tab ? [{ ...entry, tab }] : []
  })
  if (added.length === 0) return { catalog, fresh: null }
  const tabs = new Set(added.map((entry) => entry.tab.id))
  return {
    catalog: { ...catalog, entries: [...catalog.entries, ...added] },
    fresh: { tabs, option: draft.id },
  }
}
