/**
 * The head of the ui's bottom sheet (`drawer.tsx`), for a sheet that shows a thing by its name (a
 * file, a diff, a terminal, a page of the app): pinned under the grip, the name with what leads it
 * (a document's glyph), what goes beside it (a diff's steps), and Close at the end, a finger's
 * 44px. The sheet shuts by its gestures too (a swipe down, a tap above it, Back); Close is the way
 * a person sees, and the one an assistive tool names. A sheet with no head names itself for
 * assistive tools alone, as a menu's does.
 */
import type { ReactNode } from 'react'

import { Icon } from '../icons/icon.tsx'

/** What a sheet's head holds beside its title. */
export interface SheetHead {
  /** Before the name: a document's glyph. */
  readonly lead?: ReactNode
  /** After the name, before Close: a diff's steps, a file's view. */
  readonly tools?: ReactNode
}

export function SheetHeadRow(props: {
  readonly title: string
  readonly head: SheetHead
  readonly close: () => void
}) {
  const { title, head, close } = props
  return (
    <div className="lx-sheet-head">
      <span className="lx-sheet-name" aria-hidden="true">
        {head.lead}
        <span>{title}</span>
      </span>
      {head.tools}
      <button type="button" className="lx-line-button" aria-label="Close" onClick={close}>
        <Icon name="cross" size={18} />
      </button>
    </div>
  )
}
