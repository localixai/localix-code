/**
 * The session's History (⌘Y, the Window menu), a project's tabs listed: a menu under the bar's
 * History button, each tab its kind's mark and its name, under it its place and what became of it
 * ("src/cart.ts · closed", "open"), one that is no longer open drawn quieter, the newest first
 * (`tab-history.ts`), "No History" when there is none. Picked, an open one is shown and a closed
 * one opened again in front.
 */
import { Icon } from '../icons/icon.tsx'
import type { ListEntry } from '../controls/option-list.tsx'
import type { MenuAsk } from '../controls/menu.tsx'
import { Menu } from '../controls/menu.tsx'
import { labelOf, TabGlyph } from './doc-tab.tsx'
import { pathOf } from './docs.ts'
import type { WorkDocs } from './docs.ts'
import { keyWords } from './keys.ts'
import { historyOf } from './tab-history.ts'

const NONE = 'none'

export function HistoryMenu(props: {
  readonly docs: WorkDocs
  readonly programs: ReadonlyMap<string, string>
  /** An open document shown. */
  readonly show: (key: string) => void
  /** A closed document opened again. */
  readonly again: (key: string) => void
  /** ⌘Y's ask to open it. */
  readonly openAsk: MenuAsk | null
}) {
  const past = historyOf(props.docs)
  const shortcut = keyWords('history')
  const name = shortcut === '' ? 'Tab History' : `Tab History (${shortcut})`
  const entries: readonly ListEntry[] = past.length
    ? past.map((each) => ({
        id: each.key,
        lead: <TabGlyph doc={each.doc} />,
        label: labelOf(each.doc, props.programs),
        detail: [pathOf(each.doc), each.closed ? 'closed' : 'open'].filter(Boolean).join(' · '),
        quiet: each.closed,
      }))
    : [{ id: NONE, label: 'No History', disabled: true }]
  return (
    <Menu
      label="Tab History"
      side="bottom"
      align="end"
      fixed
      entries={entries}
      openAsk={props.openAsk}
      pick={({ id }) => {
        const each = past.find((one) => one.key === id)
        if (each === undefined) return
        if (each.closed) props.again(each.key)
        else props.show(each.key)
      }}
      trigger={(trigger) => (
        <button
          type="button"
          className="lx-window-action"
          {...trigger}
          title={name}
          aria-label={name}
        >
          <Icon name="history" size={16} />
        </button>
      )}
    />
  )
}
