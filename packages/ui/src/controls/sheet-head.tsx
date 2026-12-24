/**
 * The head of the ui's bottom sheet (`drawer.tsx`), for a sheet that shows a thing by its name (a
 * file, a diff, a terminal, a page of the app): pinned under the grip, the name with what leads it
 * (a document's glyph), what goes beside it (a diff's steps), and Close at the end, a finger's
 * 44px. The sheet shuts by its gestures too (a swipe down, a tap above it, Back); Close is the way
 * a person sees, and the one an assistive tool names. A sheet with no head names itself for
 * assistive tools alone, as a menu's does. A page opened inside a sheet (`sheet-stack.tsx`) takes
 * the same head with Back before its name and no Close: the sheet's own gestures shut it.
 */
import type { ReactNode } from 'react'

import { Icon } from '../icons/icon.tsx'

/** What a sheet's head holds beside its title. */
export interface SheetHead {
  /** In the title's place, a name that does more than say it (a web page's, with its address). */
  readonly name?: ReactNode
  /** Before the name: a document's glyph. */
  readonly lead?: ReactNode
  /** After the name, before Close: a diff's steps, a file's view. */
  readonly tools?: ReactNode
  /** What Close does where it is more than putting the sheet by. */
  readonly shut?: () => void
}

export function SheetHeadRow(props: {
  readonly title: string
  readonly head: SheetHead
  /** Close at the end, for the sheet's own head. */
  readonly close?: () => void
  /** Back before the name, for a page opened inside the sheet. */
  readonly back?: () => void
}) {
  const { title, head, back } = props
  const close = props.close && (head.shut ?? props.close)
  return (
    <div className="lx-sheet-head" data-back={back ? '' : undefined}>
      {back ? (
        <button type="button" className="lx-line-button" aria-label="Back" onClick={back}>
          <Icon name="back" size={18} />
        </button>
      ) : null}
      {head.name ?? (
        <span className="lx-sheet-name" aria-hidden={back ? undefined : 'true'}>
          {head.lead}
          <span>{title}</span>
        </span>
      )}
      {head.tools}
      {close ? (
        <button type="button" className="lx-line-button" aria-label="Close" onClick={close}>
          <Icon name="cross" size={18} />
        </button>
      ) : null}
    </div>
  )
}
