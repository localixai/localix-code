/**
 * A row whose actions a long press opens, in the ui's one menu (under a finger its bottom sheet,
 * as a file's row in the Files tree does): a phone's lists leave the sideways swipe to their pages
 * (Sessions, Files, Git, Tabs, the computers' tabs), so a row takes none of it. The row is
 * pressed as ever; the lifted finger's click is not the row's. The actions are also one button a
 * keyboard and a reader reach, kept out of sight, and a right click opens them under a mouse.
 * Nothing is done by the hold itself; an action that cannot be undone asks first, where the
 * caller asks.
 */
import type { ReactNode } from 'react'
import { useState } from 'react'

import { Icon } from '../icons/icon.tsx'
import type { IconName } from '../lib/icon-names.ts'
import { useCoarse } from '../lib/screen.ts'
import { useHold } from '../lib/use-hold.ts'
import type { MenuAsk } from './menu.tsx'
import { Menu } from './menu.tsx'

export interface RowAct {
  /** Its words in the menu. */
  readonly label: string
  /** Its glyph before the words, in a finger's sheet. */
  readonly icon: IconName
  readonly run: () => void
  /** Red, after a hairline: it removes or ends something. */
  readonly danger?: boolean
}

export function HoldRow(props: {
  /** The row itself: its own button or link, pressed as ever. */
  readonly children: ReactNode
  readonly acts: readonly RowAct[]
  /** The row's name, for the menu's. */
  readonly label: string
}) {
  const [ask, setAsk] = useState<MenuAsk | null>(null)
  const coarse = useCoarse()
  const show = () => setAsk({ asked: () => setAsk(null) })
  const hold = useHold(show)
  const label = `Actions for ${props.label}`
  const entries = props.acts.map((act, at) => ({
    id: String(at),
    label: act.label,
    ...(coarse ? { lead: <Icon name={act.icon} /> } : {}),
    ...(act.danger ? { danger: true, divided: at > 0 } : {}),
  }))
  return (
    <div
      className="lx-hold-row"
      {...hold.pointer}
      onContextMenu={(event) => {
        if (hold.onContextMenu(event)) return
        event.preventDefault()
        show()
      }}
      onClickCapture={(event) => {
        if (hold.held(event)) event.stopPropagation()
      }}
    >
      {props.children}
      <Menu
        label={label}
        entries={entries}
        pick={(entry) => props.acts[Number(entry.id)]?.run()}
        openAsk={ask}
        align="end"
        fixed
        className="lx-hold-row-menu"
        trigger={(trigger) => (
          <button type="button" className="lx-hold-row-acts" aria-label={label} {...trigger} />
        )}
      />
    </div>
  )
}
