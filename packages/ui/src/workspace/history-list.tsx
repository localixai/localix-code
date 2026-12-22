/**
 * Tab History (⌘Y, the Window menu, the bar's ⋯), the session's tabs as the ⋯ menu lists them:
 * each its kind's mark and its name, under it its place and what became of it
 * ("src/cart.ts · closed", "open"), one that is no longer open drawn quieter, the newest first
 * (`tab-history.ts`), "No History" when there is none. Picked, an open one is shown and a closed
 * one opened again in front.
 */
import type { ListEntry } from '../controls/option-list.tsx'
import type { PageStore } from '../page/store.ts'
import { labelOf, TabGlyph } from './doc-tab.tsx'
import { pathOf } from './docs.ts'
import type { Front, Work } from './front.ts'
import { usePageSelector } from './snapshot.ts'
import { historyOf, reopenedOf } from './tab-history.ts'
import { useTabNames } from './tab-names.ts'

const NONE: ListEntry = { id: 'none', label: 'No History', disabled: true }

/** The session's tabs as a menu's entries, and what picking one does. */
export function useHistoryList(store: PageStore, work: Work, front: Front) {
  const programs = useTabNames(usePageSelector(store, (snap) => snap.view.terminals.list))
  const past = historyOf(work.docs)
  const entries = past.map(({ key, doc, closed }): ListEntry => ({
    id: key,
    lead: <TabGlyph doc={doc} />,
    label: labelOf(doc, programs),
    detail: [pathOf(doc), closed ? 'closed' : 'open'].filter(Boolean).join(' · '),
    quiet: closed,
  }))
  const pick = ({ id }: ListEntry) => {
    const each = past.find((one) => one.key === id)
    if (each === undefined) return
    if (!each.closed) return front.show(id)
    work.change((now) => reopenedOf(now, id))
    front.toDoc()
  }
  return { label: 'Tab History', entries: entries.length > 0 ? entries : [NONE], pick }
}
