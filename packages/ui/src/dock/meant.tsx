/**
 * Holds a question that came up by itself from presses not meant for it (`lib/meant.ts`): for its
 * first moment neither a key nor a click gets to it, but for Tab, which answers nothing. `of` names the question: the next one has a
 * moment of its own.
 */
import type { KeyboardEvent, ReactNode, SyntheticEvent } from 'react'

import { useMeant } from '../lib/meant.ts'

export function Meant({ of, children }: { readonly of: string; readonly children: ReactNode }) {
  const isMeant = useMeant(of, true)
  const hold = (event: SyntheticEvent) => {
    if (isMeant()) return
    event.preventDefault()
    event.stopPropagation()
  }
  const holdKey = (event: KeyboardEvent) => {
    if (event.key !== 'Tab') hold(event)
  }
  return (
    <div className="lx-meant" onClickCapture={hold} onKeyDownCapture={holdKey}>
      {children}
    </div>
  )
}
