/**
 * A pane as a place to let a tab go (docs/windows.md "A tab carried over the panes"): the tab lands
 * on the side of the pane whose edge the pointer is nearest, beside it in its tab, and the half it
 * would take is marked while it is over it. A tab over its own pane is not taken. Through the one
 * drag mechanism (`drag/`).
 */
import type { DragEvent, ReactNode } from 'react'
import { useState } from 'react'

import { useDropTarget } from '../drag/use-drag.ts'
import type { Side } from './pane-geometry.ts'

/** The side of `box` whose edge the point `x`, `y` is nearest. */
export function sideAt(box: DOMRect, x: number, y: number): Side {
  const near: readonly [Side, number][] = [
    ['left', (x - box.left) / box.width],
    ['right', (box.right - x) / box.width],
    ['up', (y - box.top) / box.height],
    ['down', (box.bottom - y) / box.height],
  ]
  return near.reduce((best, each) => (each[1] < best[1] ? each : best))[0]
}

export function PaneDrop(props: {
  /** The pane's document key: a tab of that key is its own and not taken. */
  readonly pane: string
  /** Tab `key` let go on `side` of this pane. */
  readonly land: (key: string, side: Side) => void
  readonly children: ReactNode
}) {
  const [side, setSide] = useState<Side>('right')
  const target = useDropTarget({
    takes: ({ kind, payload }) => {
      if (kind !== 'tab' || payload === null || !('tab' in payload)) return null
      return payload.tab.key === props.pane ? null : 'move'
    },
    // It lands where it stood while carried: the half marked under the last move.
    drop: ({ payload }) => {
      if (payload === null || !('tab' in payload)) return
      props.land(payload.tab.key, side)
    },
  })
  const over = (event: DragEvent<HTMLDivElement>) => {
    target.props.onDragOver(event)
    const next = sideAt(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY)
    if (next !== side) setSide(next)
  }
  return (
    <div className="absolute inset-0" {...target.props} onDragOver={over}>
      {props.children}
      {target.over === null ? null : <div className="lx-drop-half" data-side={side} />}
    </div>
  )
}
