/** A page inside a panel of Settings (a machine's Log), with Back and its name, on the ui's rows (`controls/setting-rows.tsx`). */
import type { ReactNode } from 'react'
import { useLayoutEffect, useRef } from 'react'

import { IconButton } from '../controls/button.tsx'
import { useMarkAncestors } from '../lib/mark-ancestors.ts'
import { usePanelHead } from './panel-head.tsx'

export function Page(props: {
  readonly title: string
  readonly back: () => void
  /** A page of a stream or a table (the log): the place's whole width and height, its own scroll. */
  readonly wide?: boolean
  readonly children: ReactNode
}) {
  const claim = usePanelHead()
  const back = useRef(props.back)
  back.current = props.back
  useLayoutEffect(() => {
    if (!claim) return undefined
    claim([{ title: props.title, back: () => back.current() }])
    return () => claim([])
  }, [claim, props.title])
  const page = useRef<HTMLDivElement>(null)
  // A wide page takes its settings pages' whole place (`prefs.css`, `[data-wide]`).
  useMarkAncestors(page, {
    selector: '.lx-settings-page',
    attribute: 'data-wide',
    on: props.wide === true,
    every: true,
  })
  return (
    <div ref={page} className="lx-dpage" data-wide={props.wide === true ? '' : undefined}>
      {claim ? null : (
        <div className="lx-dpage-head">
          <IconButton icon="back" size="sm" label="Back" onClick={props.back} />
          <h2 className="lx-dpage-title">{props.title}</h2>
        </div>
      )}
      {props.children}
    </div>
  )
}
