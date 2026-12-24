/**
 * A split tab drawn: each pane where the tree lays it in the centre's room, a line between two,
 * and on each line a divider the person drags (the panes follow it one to one), moves with the
 * arrows, or makes its branch even with a double click or Home (docs/windows.md "A tab's tree in
 * the window"). A press or the keys in a pane put it in use. Zoomed, or where the room is too
 * small for every pane's least (a phone, a narrow window), the pane in use is drawn alone over
 * the tab and the others are put by at their own size, so nothing they hold is told a new one.
 */
import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'

import { Splitter } from '../controls/splitter.tsx'
import { cn } from '../kit/cn.ts'
import type { Divider, Rect } from './pane-geometry.ts'
import { dividersOf, laidOut, leastOf } from './pane-geometry.ts'
import { LEAST_SHARE } from './pane-tree.ts'
import type { Split } from './split-keys.ts'

/** Whether `room` is too small for every pane of a split to keep its least either way. */
export const tooSmall = (split: Split, room: Rect): boolean =>
  leastOf(split.tree, true) > room.w || leastOf(split.tree, false) > room.h

export interface SplitViewProps {
  readonly split: Split
  /** The centre's room, measured. */
  readonly room: Rect
  /** Whether every pane is drawn: not zoomed, and room for each. */
  readonly whole: boolean
  readonly body: (key: string) => ReactNode
  /** Pane `key` put in use (a press, the keys moved into it). */
  readonly focus: (key: string) => void
  /** A divider let go of, or moved by its keys: the share before it of its branch. */
  readonly resize: (divider: Divider, share: number) => void
  /** A divider's branch made even. */
  readonly even: (divider: Divider) => void
}

const place = (rect: Rect) => ({ left: rect.x, top: rect.y, width: rect.w, height: rect.h })

/** One pane: where it lies, in use or not; the keys follow a press into it. */
function Leaf(props: {
  readonly rect: Rect | null
  readonly focused: boolean
  readonly hidden: boolean
  readonly focus: () => void
  readonly children: ReactNode
}) {
  const node = useRef<HTMLDivElement>(null)
  const { focused, hidden } = props
  useEffect(() => {
    if (!focused || hidden) return undefined
    // After the panes' own first focus (a terminal takes the keys as it opens), the one in use.
    const frame = requestAnimationFrame(() => {
      const leaf = node.current
      if (leaf === null || leaf.contains(document.activeElement)) return
      leaf.querySelector<HTMLElement>('textarea, [contenteditable="true"]')?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [focused, hidden])
  return (
    <div
      ref={node}
      data-pane-focus={focused || undefined}
      data-glide=""
      className={cn(
        'absolute overflow-clip',
        props.rect === null && 'inset-0',
        hidden && 'invisible',
      )}
      inert={hidden}
      style={props.rect === null ? undefined : place(props.rect)}
      onPointerDownCapture={focused ? undefined : props.focus}
      onFocusCapture={focused ? undefined : props.focus}
    >
      {props.children}
    </div>
  )
}

function DividerLine(
  props: { readonly divider: Divider } & Pick<SplitViewProps, 'resize' | 'even'>,
) {
  const { divider } = props
  const { free, first, pair, across } = divider
  const value = Math.round(first * free)
  const share = (px: number) => divider.before + px / free
  return (
    <div className="lx-pane-line" style={place(divider.line)}>
      <Splitter
        label={across ? 'Pane width' : 'Pane height'}
        value={value}
        min={Math.round(Math.max(LEAST_SHARE * free, divider.leastFirst))}
        max={Math.round(Math.min((pair - LEAST_SHARE) * free, pair * free - divider.leastSecond))}
        reset={Math.round((pair / 2) * free)}
        grows={across ? 'right' : 'down'}
        set={(px) => props.resize(divider, share(px))}
        onReset={() => props.even(divider)}
        className={across ? 'left-0' : 'top-0'}
      />
    </div>
  )
}

export function SplitView(props: SplitViewProps) {
  const { split, room, whole } = props
  const laid = laidOut(split.tree, room)
  return (
    <div className="absolute inset-0">
      {laid.map(([key, rect]) => {
        const focused = key === split.focus
        return (
          <Leaf
            key={key}
            rect={whole || !focused ? rect : null}
            focused={focused}
            hidden={!whole && !focused}
            focus={() => props.focus(key)}
          >
            {props.body(key)}
          </Leaf>
        )
      })}
      {whole
        ? dividersOf(split.tree, room).map((divider) => (
            <DividerLine
              key={`${divider.path.join('.')}:${divider.at}`}
              divider={divider}
              resize={props.resize}
              even={props.even}
            />
          ))
        : null}
    </div>
  )
}
