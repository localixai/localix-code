/**
 * The chat made small, folded to the edge of the screen (docs/ui.md "Over other apps"): a sliver with a speck for each session, which grows, as the
 * pointer comes to it, into a shelf of their marks, and a card of the one that is pointed at, which travels along with the pointer. It is black whatever
 * the theme, as the edge of the screen is that it grows out of. One spring moves all of it: the outline, the marks and how much of them is seen are read from the same number at each
 * frame, so nothing arrives before anything else. The window it stands in is as large as it gets (`shelf-room.ts`), and is never resized.
 */
import type { MotionValue } from 'motion/react'
import {
  animate,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useTransform,
} from 'motion/react'
import type { CSSProperties, ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'

import { MOTION } from '../motion/transitions.ts'
import type { Edge } from '../lib/screen-edge.ts'
import type { OnCall, ShelfItem, Stage } from './shelf-item.ts'
import { onShelf } from './shelf-item.ts'
import { One } from './shelf-mark.tsx'
import { ShelfPane } from './shelf-pane.tsx'
import type { Full, Pane, Part, Room } from './shelf-room.ts'
import { bodyAt, markAt, partsOf, roomOf, sizeOf } from './shelf-room.ts'
import { bodyPath, LAID } from './shelf-shape.ts'
import { ShelfStage } from './shelf-stage.ts'

/** The keys are at it. A web view puts the focus on its first button as its window is shown, though that has no keys and nobody asked. */
const isByKeys = ({ target }: { readonly target: Element }): boolean =>
  document.hasFocus() && target.matches(':focus-visible')

/** The last along the edge is no session, but the way to the chat. */
const OPEN = ':open'

/** In so much time a card or a chat is back in it, for the most part. */
const TAKEN_S = 0.13

/** How far it is open, as a spring has it. */
function useOpen(isOpen: boolean, holds: boolean): MotionValue<number> {
  const still = useReducedMotion() ?? false
  const open = useMotionValue(isOpen ? 1 : 0)
  // What stands beside it is taken in first.
  const held = useRef(holds)
  if (isOpen) held.current = holds
  useEffect(() => {
    const to = isOpen ? 1 : 0
    if (still) return open.jump(to)
    const delay = !isOpen && held.current ? TAKEN_S : 0
    const going = animate(open, to, { ...MOTION.unfold, delay })
    return () => going.stop()
  }, [open, isOpen, still])
  return open
}

interface News {
  readonly id: string
}

/** The stage as it is now, which session it is at, and what the pointer, the keys and what comes do to it. */
function useStage(held: Stage | undefined, news: News | null, dwells: (id: string) => void) {
  const [stage, setStage] = useState<Stage>('rest')
  const [pointed, setPointed] = useState<string | null>(null)
  const told = useRef({ pointed, dwells })
  told.current = { pointed, dwells }
  const [by] = useState(
    () =>
      new ShelfStage(setStage, () => {
        const { pointed: id, dwells: tell } = told.current
        if (id !== null) tell(id)
      }),
  )
  useEffect(() => by.ends, [by])
  useEffect(() => {
    if (news === null) return
    setPointed(news.id)
    by.peeks()
  }, [news, by])
  const now = held ?? stage
  return {
    stage: now,
    /** Nobody is at it: the pointer has gone, and no keys are there. */
    isLeft: stage === 'rest',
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
  readonly room: Room
  readonly enter: () => void
}

/** The black of it, its outline read from the spring at each frame. */
function Body({ open, edge, full, room, enter }: BodyProps) {
  const outline = useTransform(open, (value) => bodyPath(bodyAt(value, full)))
  const path = useRef<SVGPathElement>(null)
  useMotionValueEvent(outline, 'change', (d) => path.current?.setAttribute('d', d))
  return (
    <svg className="lx-shelf-body" {...sizeOf(edge, room)} aria-hidden="true">
      <path ref={path} d={outline.get()} transform={LAID[edge](room.deep)} onPointerEnter={enter} />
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
  /** The chat that is open beside it, of that session, null the one that is no session yet; absent, none is. */
  readonly chat?: { readonly of: string | null; readonly draws: ReactNode } | null
  /** The pointer has stayed on that session's card: its chat is wanted. */
  readonly dwells?: (id: string) => void
  /** The pointer has gone from it and from the open chat. */
  readonly left?: () => void
  /** The place it stands in, and where along the edge its middle is; absent, as large as a card needs, and the middle of that. */
  readonly room?: Room & { readonly middle: number }
  /** Hears what is drawn in its room, each time that changes. */
  readonly draws?: (parts: readonly Part[]) => void
  /** The stage it is held at, in a frame of the catalogue. */
  readonly held?: Stage
}

/** The stage it is at, with the open chat as a card that stays; who rests on a card wants its chat, and who leaves lets go of it. */
function useStays({ items, held, news = null, chat = null, dwells, left }: ShelfProps) {
  const isOpen = chat !== null
  const stays = useStage(isOpen ? 'card' : held, news, (id) => {
    // What asks is answered in its card, and the way to the chat is pressed.
    const isAsking = items.some((item) => item.id === id && item.answers !== undefined)
    if (!isAsking && id !== OPEN && id !== chat?.of) dwells?.(id)
  })
  const { isLeft } = stays
  const wasAt = useRef(false)
  useEffect(() => {
    if (isOpen && isLeft && wasAt.current) left?.()
    wasAt.current = !isLeft
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isLeft])
  return stays
}

/** Which session's card stands beside it, none with an open chat, and the mark that what stands there is of: one that is on no mark comes out of the way
 *  to it, which is the last. */
function toldOf(
  shown: readonly ShelfItem[],
  chat: ShelfProps['chat'],
  { stage, pointed }: { readonly stage: Stage; readonly pointed: string | null },
) {
  const placeOf = (id: string | null) => shown.findIndex((item) => item.id === id)
  const isCard = !chat && stage === 'card' && pointed !== OPEN
  const told = isCard ? shown[Math.max(0, placeOf(pointed))] : undefined
  const place = placeOf(chat ? chat.of : (told?.id ?? null))
  const at = place < 0 ? shown.length : place
  // With nothing beside it none is marked, but for the way to the chat as that is pointed at.
  const isMarked = Boolean(chat) || told !== undefined || (stage === 'card' && pointed === OPEN)
  return { told, at, marked: isMarked ? at : null }
}

/** Tells what is drawn in its room, each time that changes. */
function useDraws(
  { edge, draws }: Pick<ShelfProps, 'edge' | 'draws'>,
  now: { readonly stage: Stage; readonly pane: Pane | null },
  { count, specks, middle }: Full,
  { deep, long }: Room,
): void {
  const { stage, pane } = now
  useEffect(() => {
    draws?.(partsOf(edge, { stage, pane }, { count, specks, middle }, { deep, long }))
  }, [draws, edge, stage, pane, count, specks, deep, long, middle])
}

export function Shelf(props: ShelfProps) {
  const { items, edge, pick, call = null, chat = null } = props
  const { stage, by, pointed, points, goes } = useStays(props)
  const shown = onShelf(items)
  const count = shown.length + 1
  const own = roomOf(edge)
  const room = props.room ?? { ...own, middle: own.long / 2 }
  // With no session the sliver still says where the chat is.
  const specks = count - (call === null && shown.length > 0 ? 1 : 0)
  const full = { count, specks, middle: room.middle }
  const [pane, setPane] = useState<Pane | null>(null)
  const open = useOpen(stage !== 'rest', pane !== null)
  const { told, at, marked } = toldOf(shown, chat, { stage, pointed })
  const stands = { open, edge, full, deep: room.deep }
  useDraws(props, { stage, pane }, full, room)
  return (
    <nav
      className="lx-shelf"
      data-edge={edge}
      data-stage={stage}
      aria-label="Sessions"
      style={{ ...sizeOf(edge, room), '--lx-shelf-long': `${room.long}px` } as CSSProperties}
      onPointerLeave={by.leaves}
      onFocus={(event) => (isByKeys(event) ? by.opens() : undefined)}
      onBlur={(event) =>
        event.currentTarget.contains(event.relatedTarget) ? undefined : by.leaves()
      }
      onKeyDown={(event) => (event.key === 'Escape' ? by.folds() : undefined)}
    >
      <Body open={open} edge={edge} full={full} room={room} enter={by.comes} />
      <ShelfPane
        item={told}
        chat={chat?.draws ?? null}
        at={markAt(1, at, full).along}
        edge={edge}
        room={room}
        enter={by.comes}
        press={goes(() => (told === undefined ? undefined : pick(told.id)))}
        stands={setPane}
      />
      {shown.map((item, index) => (
        <One
          key={item.id}
          {...stands}
          at={index}
          item={item}
          call={null}
          isPointed={index === marked}
          points={points(item.id)}
          press={goes(() => pick(item.id))}
        />
      ))}
      <One
        {...stands}
        at={count - 1}
        item={null}
        call={call}
        isPointed={marked === count - 1}
        points={points(OPEN)}
        press={goes(props.open)}
      />
    </nav>
  )
}
