/**
 * The centre's row of tabs: one for each document alone and one for each split (`splits.ts`), where
 * the first document it holds stands. Where the centre has no room for a split's panes side by
 * side, its panes are tabs of their own in its place, one row of a session's panes, and the one in
 * use stays in sight. A tab's menu offers Open in Split View beside the pane in front, and on a
 * split Move Pane to New Tab.
 */
import type { TabPart } from './doc-tab.tsx'
import { DocTab, labelOf } from './doc-tab.tsx'
import type { DocDrag } from './doc-drag.tsx'
import type { Doc, WorkDocs } from './docs.ts'
import { docKey, fileOf } from './docs.ts'
import type { RowTab } from './splits.ts'
import { tabsOf } from './splits.ts'
import type { TabSplit, TabWays } from './tab-menu.tsx'

export interface RowProps {
  readonly docs: WorkDocs
  /** The chat is in front of the documents (one pane of both): no tab of theirs is. */
  readonly chatFront: boolean
  /** Whether the split in front lays its panes as tabs of their own. */
  readonly narrow: boolean
  readonly programs: ReadonlyMap<string, string>
  readonly typed: (path: string) => boolean
  readonly show: (key: string) => void
  /** A document closed (a pane of a split alone). */
  readonly closeDoc: (key: string) => void
  /** A tab closed (a split with every pane). */
  readonly closeTab: (key: string) => void
  readonly drag?: DocDrag | undefined
  readonly ways?: TabWays | undefined
}

/** The row's tabs with the split in front laid out as its panes where it is narrow. */
function drawnTabs(docs: WorkDocs, narrow: boolean): readonly RowTab[] {
  const front = docs.front
  return tabsOf(docs).flatMap((tab): RowTab[] => {
    if (!narrow || tab.split === null || !tab.members.includes(front ?? '')) return [tab]
    const byKey = new Map(docs.docs.map((doc) => [docKey(doc), doc]))
    return tab.members.flatMap((key) => {
      const doc = byKey.get(key)
      return doc === undefined ? [] : [{ key, doc, members: [key], split: tab.split }]
    })
  })
}

/** A tab's place to the split: a split's own, beside the tab in front, or none (it is in front). */
function splitPlace(tab: RowTab, front: string | null, inFrontTab: boolean): TabSplit {
  if (tab.split !== null) return 'in'
  if (front === null || inFrontTab) return null
  return 'beside'
}

export function CenterRow(props: RowProps) {
  const { docs, chatFront, programs } = props
  const tabs = drawnTabs(docs, props.narrow)
  const keys = tabs.map((tab) => tab.key)
  const byKey = new Map(docs.docs.map((doc) => [docKey(doc), doc]))
  const typedIn = (doc: Doc | undefined) => {
    const path = doc === undefined ? null : fileOf(doc)
    return path !== null && props.typed(path)
  }
  return tabs.map((tab) => {
    const inFront = !chatFront && tab.members.includes(docs.front ?? '')
    const several = tab.members.length > 1
    const parts: readonly TabPart[] | undefined =
      tab.split === null || !several
        ? undefined
        : tab.members.flatMap((key) => {
            const doc = byKey.get(key)
            if (doc === undefined) return []
            const show = () => props.show(key)
            const focused = key === tab.split?.focus
            return [{ key, doc, label: labelOf(doc, programs), focused, show }]
          })
    const split = splitPlace(tab, docs.front, inFront)
    return (
      <DocTab
        key={several ? `split:${tab.members.join('|')}` : tab.key}
        doc={tab.doc}
        label={labelOf(tab.doc, programs)}
        parts={parts}
        zoomed={tab.split?.zoomed === true && several}
        front={inFront}
        typed={tab.members.some((key) => typedIn(byKey.get(key)))}
        show={() => props.show(tab.key)}
        drag={props.drag}
        close={() => (several ? props.closeTab(tab.key) : props.closeDoc(tab.key))}
        menu={
          props.ways
            ? { keys, ways: props.ways, close: props.closeTab, split: split ?? undefined }
            : undefined
        }
      />
    )
  })
}
