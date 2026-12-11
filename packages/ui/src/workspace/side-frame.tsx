/**
 * Where the side stands: beside the panes at its width or, where it does not fit (`panes.ts`),
 * out of sight until its host opens it over the panes with a shade over the rest. The page has
 * one rail, its host's (the web's sections, the platform's), so the side has no button of its
 * own: the rail's workspace button opens and shuts it, as the desktop's side button does. One
 * frame for all, so the side is never drawn anew between them.
 */
import { useEffect } from 'react'
import type { ReactNode } from 'react'

import { Splitter } from '../controls/splitter.tsx'
import { SIDE, SIDE_MIN } from './panes.ts'

export type SidePlace = 'beside' | 'over' | 'hidden'

const FRAMES: Readonly<Record<SidePlace, string>> = {
  beside: 'relative flex shrink-0 border-r border-border',
  over: 'absolute inset-y-0 left-0 z-30 flex animate-in border-r border-border bg-background shadow-xl slide-in-from-left-4 fade-in-0',
  hidden: 'hidden',
}

export function SideFrame(props: {
  readonly place: SidePlace
  readonly width: number | null
  /** Beside the panes, its edge is dragged up to `most`; the width the person sets is kept. */
  readonly resize: { readonly most: number; readonly set: (width: number) => void }
  readonly close: () => void
  readonly children: ReactNode
}) {
  const { place, close } = props
  const over = place === 'over'
  useEffect(() => {
    if (!over) return undefined
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [over, close])
  const size = over
    ? { width: `min(${SIDE}px, calc(100% - 48px))` }
    : { width: props.width ?? undefined }
  return (
    <>
      {over ? (
        <button
          type="button"
          aria-label="Close the sidebar"
          tabIndex={-1}
          onClick={close}
          className="absolute inset-0 z-20 animate-in bg-background/70 backdrop-blur-sm fade-in-0"
        />
      ) : null}
      <div className={FRAMES[place]} style={size}>
        {props.children}
        {place === 'beside' && props.width !== null ? (
          <Splitter
            label="Sidebar width"
            value={props.width}
            min={SIDE_MIN}
            max={props.resize.most}
            reset={SIDE}
            grows="right"
            set={props.resize.set}
            className="right-0"
          />
        ) : null}
      </div>
    </>
  )
}
