/**
 * The chat made small, folded to the edge of the screen (docs/ui.md "Over other apps"): a sliver with a speck for each session, which grows, as the
 * pointer comes to it, into a shelf of their marks, and a card of the one that is pointed at, which travels along with the pointer. It is black whatever
 * the theme, as the edge of the screen is that it grows out of. One spring moves all of it: the outline, the marks and how much of them is seen are read from the same number at each
 * frame, so nothing arrives before anything else. The window it stands in is as large as it gets (`shelf-room.ts`), and is never resized.
 */
import type { MotionValue } from 'motion/react'
import { useMotionValueEvent, useReducedMotion, useSpring, useTransform } from 'motion/react'
import { useEffect, useRef, useState } from 'react'

import { MOTION } from '../motion/transitions.ts'
import { ShelfCard } from './shelf-card.tsx'
import type { Edge } from '../lib/screen-edge.ts'
import type { OnCall, ShelfItem, Stage } from './shelf-item.ts'
import { onShelf } from './shelf-item.ts'
import { One } from './shelf-mark.tsx'
import type { Full, Part } from './shelf-room.ts'
import { bodyAt, markAt, partsOf, roomOf, sizeOf } from './shelf-room.ts'
import { bodyPath, LAID } from './shelf-shape.ts'
import { ShelfStage } from './shelf-stage.ts'

/** The keys are at it. A web view puts the focus on its first button as its window is shown, though that has no keys and nobody asked. */
const isByKeys = ({ target }: { readonly target: Element }): boolean =>
  document.hasFocus() && target.matches(':focus-visible')

/** The last along the edge is no session, but the way to the chat. */
const OPEN = ':open'

/** How far it is open, as a spring has it. */
function useOpen(isOpen: boolean): MotionValue<number> {
  const still = useReducedMotion() ?? false
  const open = useSpring(isOpen ? 1 : 0, MOTION.unfold)
  useEffect(() => {
    if (still) open.jump(isOpen ? 1 : 0)
    else open.set(isOpen ? 1 : 0)
  }, [open, isOpen, still])
  return open
}

interface News {
  readonly id: string
}

/** The stage as it is now, which session it is at, and what the pointer, the keys and what comes do to it. */
function useStage(held: Stage | undefined, news: News | null) {
  const [stage, setStage] = useState<Stage>('rest')
  const [pointed, setPointed] = useState<string | null>(null)
  const [by] = useState(() => new ShelfStage(setStage))
  useEffect(() => by.ends, [by])
  useEffect(() => {
    if (news === null) return
    setPointed(news.id)
    by.peeks()
  }, [news, by])
  const now = held ?? stage
  return {
    stage: now,
    by,
    pointed,
    points: (id: string) => () => {
      setPointed(id)
      by.stays()
    },
    /** At rest it is too narrow to press one of them: a press opens it. Else it stays as it is: the chat comes out of the card that was
     *  pressed, and the shelf goes with it. */
    goes: (act: () => void) => () => (now === 'rest' ? by.opens() : act()),
  }
}

interface BodyProps {
  readonly open: MotionValue<number>
  readonly edge: Edge
  readonly full: Full
  readonly deep: number
  readonly enter: () => void
}

/** The black of it, its outline read from the spring at each frame. */
function Body({ open, edge, full, deep, enter }: BodyProps) {
  const outline = useTransform(open, (value) => bodyPath(bodyAt(value, full)))
  const path = useRef<SVGPathElement>(null)
  useMotionValueEvent(outline, 'change', (d) => path.current?.setAttribute('d', d))
  return (
    <svg className="lx-shelf-body" {...sizeOf(edge, { deep, long: full.long })} aria-hidden="true">
      <path ref={path} d={outline.get()} transform={LAID[edge](deep)} onPointerEnter={enter} />
    </svg>
  )
}

export interface ShelfProps {
  readonly items: readonly ShelfItem[]
  readonly edge: Edge
  /** Goes to that session, over the app in front. */
  readonly pick: (id: string) => void
  /** Opens the chat that is open now. */
  readonly open: () => void
  /** The call they are on; null, none. */
  readonly call?: OnCall | null
  /** The session something has just come of that is for the person: it looks out with that by itself, once for each that is given. */
  readonly news?: News | null
  /** Hears what is drawn in its room, each time that changes. */
  readonly draws?: (parts: readonly Part[]) => void
  /** The stage it is held at, in a frame of the catalogue. */
  readonly held?: Stage
}

export function Shelf(props: ShelfProps) {
  const { items, edge, pick, call = null, news = null, held } = props
  const { stage, by, pointed, points, goes } = useStage(held, news)
  const shown = onShelf(items)
  const count = shown.length + 1
  const room = roomOf(edge)
  // With no session the sliver still says where the chat is.
  const specks = count - (call === null && shown.length > 0 ? 1 : 0)
  const full = { count, specks, long: room.long }
  const open = useOpen(stage !== 'rest')
  const at = Math.max(
    0,
    shown.findIndex(({ id }) => id === pointed),
  )
  const told = stage !== 'card' || pointed === OPEN ? undefined : shown[at]
  const stands = { open, edge, full, deep: room.deep }
  const cardAt = told === undefined ? null : at
  const asks = told?.answers !== undefined
  const { draws } = props
  useEffect(() => {
    draws?.(partsOf(edge, { stage, at: cardAt, asks }, { count, specks, long: room.long }))
  }, [draws, edge, stage, cardAt, asks, count, specks, room.long])
  return (
    <nav
      className="lx-shelf"
      data-edge={edge}
      data-stage={stage}
      aria-label="Sessions"
      style={sizeOf(edge, room)}
      onPointerLeave={by.leaves}
      onFocus={(event) => (isByKeys(event) ? by.opens() : undefined)}
      onBlur={(event) =>
        event.currentTarget.contains(event.relatedTarget) ? undefined : by.leaves()
      }
      onKeyDown={(event) => (event.key === 'Escape' ? by.folds() : undefined)}
    >
      <Body {...stands} enter={by.comes} />
      <ShelfCard
        item={told}
        at={markAt(1, at, full).along}
        edge={edge}
        room={room}
        enter={by.comes}
        press={goes(() => (told === undefined ? undefined : pick(told.id)))}
      />
      {shown.map((item, index) => (
        <One
          key={item.id}
          {...stands}
          at={index}
          item={item}
          call={null}
          isPointed={item.id === told?.id}
          points={points(item.id)}
          press={goes(() => pick(item.id))}
        />
      ))}
      <One
        {...stands}
        at={count - 1}
        item={null}
        call={call}
        isPointed={stage === 'card' && pointed === OPEN}
        points={points(OPEN)}
        press={goes(props.open)}
      />
    </nav>
  )
}
