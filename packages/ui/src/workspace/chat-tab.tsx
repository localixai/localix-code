/** The same chat tab stands alone over a split pane or at the end of the document row. */
import type { ReactNode } from 'react'

import { IconButton } from '../controls/button.tsx'
import { svgOf, SessionMark } from '../controls/session-mark.tsx'
import type { PageStore } from '../page/store.ts'
import { usePageSelector } from './snapshot.ts'
import { chatOf } from './route.ts'

export interface ChatTab {
  /** What leads it (`ChatMark`). */
  readonly lead: ReactNode
  readonly label: string
  readonly front: boolean
  readonly show: () => void
  readonly close: () => void
}

/** The mark of the session that is open; of a new one, a chat's. */
export function ChatMark({ store }: { readonly store: PageStore }) {
  const { row, svg } = usePageSelector(store, ({ view, route }) => {
    const id = chatOf(route)
    const found = view.sessions.find((each) => each.id === id)
    return { row: found, svg: svgOf(found, view.connection.harnesses) }
  })
  return <SessionMark of={row} svg={svg} size={13} />
}

export function ChatTabButton({ tab }: { readonly tab: ChatTab }) {
  return (
    <div className="lx-chat-tab" data-front={tab.front || undefined}>
      <button type="button" role="tab" aria-selected={tab.front} onClick={tab.show}>
        {tab.lead}
        <span>{tab.label}</span>
      </button>
      <IconButton icon="cross" size="sm" label="Close Chat" onClick={tab.close} />
    </div>
  )
}
