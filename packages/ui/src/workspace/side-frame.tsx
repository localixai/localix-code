/**
 * Where the side stands: beside the panes at its width or, where it does not fit (`panes.ts`), out
 * of sight until its host opens it over the panes with a shade over the rest. The page has one
 * rail, its host's (the web's sections, the platform's), so the side has no button of its own: the
 * rail's workspace button opens and shuts it. One frame for all, so the side is never drawn anew
 * between them. Put away from beside the panes (its button, or its edge pulled past its least), it
 * slides out to the left at the width it had while the panes glide into its place, and goes as that
 * ends; under Reduce Motion, at once. Over the panes Escape and the system's Back shut it.
 */
import { useReducedMotion } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { AnimationEvent, ReactNode } from 'react'

import { Splitter } from '../controls/splitter.tsx'
import { topLayer, useBackLayer } from '../lib/back-steps.ts'
import { SIDE, SIDE_MIN } from './panes.ts'

export type SidePlace = 'beside' | 'over' | 'hidden'

const FRAMES: Readonly<Record<SidePlace, string>> = {
  beside: 'lx-side-frame',
  over: 'lx-side-frame lx-side-over animate-in slide-in-from-left-4 fade-in-0',
  hidden: 'hidden',
}

/** The side on its way out: out of the row, over its left edge, sliding away. */
const LEAVING = 'lx-side-leave'

/** While the side put away beside the panes slides out: the width it had, else null. */
function useLeaving(place: SidePlace, width: number | null) {
  const still = useReducedMotion() ?? false
  const [leaving, setLeaving] = useState<number | null>(null)
  const was = useRef(place)
  // The width it was last drawn at beside the panes: an edge let go may set another as it goes.
  const drawn = useRef(width)
  useLayoutEffect(() => {
    if (was.current === 'beside' && place === 'hidden' && !still) setLeaving(drawn.current)
    if (place !== 'hidden') setLeaving(null)
    was.current = place
  }, [place, still])
  useEffect(() => {
    if (place === 'beside') drawn.current = width
  })
  const gone = (event: AnimationEvent) => {
    if (event.target === event.currentTarget) setLeaving(null)
  }
  return { leaving: place === 'hidden' ? leaving : null, gone }
}

export function SideFrame(props: {
  readonly place: SidePlace
  readonly width: number | null
  /** Beside the panes, its edge is dragged up to `most`; the width the person sets is kept. */
  readonly resize: { readonly most: number; readonly set: (width: number) => void }
  readonly close: () => void
  /** Puts the side beside the panes away (`true`) and back (`false`) as its edge is held: pulled
   *  well past its least width it goes, as its button hides it, and pulled back it comes. */
  readonly put: (away: boolean) => void
  readonly children: ReactNode
}) {
  const { place, close } = props
  const over = place === 'over'
  const { leaving, gone } = useLeaving(place, props.width)
  const frame = useRef<HTMLDivElement>(null)
  useBackLayer(over)
  useEffect(() => {
    if (!over) return undefined
    // Heard before the window's own, which leave Settings under the side: one press, one step. A
    // dialog opened over the side hears it after, so the side leaves the press to it.
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || topLayer() !== frame.current) return
      event.preventDefault()
      close()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [over, close])
  const size = over
    ? { width: `min(${SIDE}px, calc(100% - 48px))` }
    : { width: leaving ?? props.width ?? undefined }
  return (
    <>
      {over ? (
        <button
          type="button"
          aria-label="Close the sidebar"
          tabIndex={-1}
          onClick={close}
          className="lx-side-veil animate-in fade-in-0"
        />
      ) : null}
      <div
        ref={frame}
        className={leaving === null ? FRAMES[place] : LEAVING}
        style={size}
        data-glide={place === 'beside' ? '' : undefined}
        onAnimationEnd={gone}
      >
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
            away={props.put}
            className="right-0"
          />
        ) : null}
      </div>
    </>
  )
}
