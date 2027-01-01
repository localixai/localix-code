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
import { Told } from './shelf-card.tsx'
import type { OnCall, ShelfItem, Stage } from './shelf-item.ts'
import { onShelf } from './shelf-item.ts'
import { CallSays, CallTold, Live, useLoud, useWords } from './shelf-live.tsx'
import type { Mark } from './shelf-mark.tsx'
import { ACTS, CALL, callMarks, One, OPEN, openMark, sessionMark } from './shelf-mark.tsx'
import type { PaneCard } from './shelf-pane.tsx'
import { ShelfPane } from './shelf-pane.tsx'
import type { Full, Pane, Part, Room } from './shelf-room.ts'
import { bodyAt, cardOf, FROM, markAt, partsOf, roomOf, sizeOf, wordsOf } from './shelf-room.ts'
import { bodyPath, LAID } from './shelf-shape.ts'
import { ShelfStage } from './shelf-stage.ts'

/** The keys are at it. A web view puts the focus on its first button as its window is shown, though that has no keys and nobody asked. */
const isByKeys = ({ target }: { readonly target: Element }): boolean =>
  document.hasFocus() && target.matches(':focus-visible')

/** In so much time a card or a chat is back in it, for the most part. */
const TAKEN_S = 0.13

/** How far it is open, as a spring has it. */
function useGrown(isOpen: boolean, holds = false): MotionValue<number> {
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
  readonly live: MotionValue<number>
  readonly edge: Edge
  readonly full: Full
  readonly room: Room
  readonly enter: () => void
}

/** The black of it, its outline read from the spring at each frame. */
function Body({ open, live, edge, full, room, enter }: BodyProps) {
  const outline = useTransform([open, live], ([wide = 0, bar = 0]: number[]) =>
    bodyPath(bodyAt(wide, full, { live: bar, edge })),
  )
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
function useStays(props: ShelfProps) {
  const { items, held, news = null, chat = null, call = null, dwells, left } = props
  const isOpen = chat !== null
  const stays = useStage(isOpen ? 'card' : held, news, (id) => {
    // What asks is answered in its card, and the way to the chat is pressed.
    const isAsking = items.some((item) => item.id === id && item.answers !== undefined)
    if (isAsking || id === chat?.of || id === OPEN || isAct(id)) return
    // The voice of a call is its chat's.
    const of = id === CALL ? (call?.of ?? null) : id
    if (of !== null && of !== chat?.of) dwells?.(of)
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

const isAct = (id: string): boolean => ACTS.some((act) => act === id)

/** The marks there are, in their order: a call's own first, then the sessions but for the one it is with, and the way to the chat. */
function marksOf(
  { pick, open, call = null }: ShelfProps,
  shown: readonly ShelfItem[],
): readonly Mark[] {
  const sessions = shown.map((item) => sessionMark(item, pick))
  const way = openMark(open, shown.length === 0)
  if (call === null) return [...sessions, way]
  const { of } = call
  return [...callMarks(call, () => (of === null ? open() : pick(of))), ...sessions, way]
}

interface Beside {
  readonly card: PaneCard | null
  /** The mark it is of; -1, the bar itself. */
  readonly at: number
  /** The mark that is shown as pointed at. */
  readonly marked: number | null
}

/** The card of that mark: a session's, or the call's; null, it has none. */
function cardAt(
  id: string,
  { edge, pick, call = null }: ShelfProps,
  shown: readonly ShelfItem[],
  press: () => void,
): PaneCard | null {
  const item = shown.find((each) => each.id === id)
  if (item !== undefined) {
    const size = cardOf(edge, item.answers === undefined ? 0 : 1)
    return { id, ...size, draws: <Told item={item} press={() => pick(id)} /> }
  }
  if (id !== CALL || call === null) return null
  return { id, ...cardOf(edge, 0), draws: <CallTold call={call} press={press} /> }
}

/** What stands beside it, none with an open chat: one that is on no mark comes out of the way to it, which is the last. */
function besideOf(
  props: ShelfProps,
  shown: readonly ShelfItem[],
  marks: readonly Mark[],
  now: { readonly stage: Stage; readonly pointed: string | null; readonly words: string },
): Beside {
  const { edge, chat = null, call = null } = props
  const { stage, pointed, words } = now
  const placeOf = (id: string | null) => marks.findIndex((mark) => mark.id === id)
  if (chat !== null) {
    const place = placeOf(chat.of === (call?.of ?? null) && call !== null ? CALL : chat.of)
    const at = place < 0 ? marks.length - 1 : place
    return { card: null, at, marked: at }
  }
  const at = Math.max(0, placeOf(pointed))
  if (stage === 'rest' && call !== null && words !== '') {
    const draws = <CallSays call={call} says={words} />
    return { card: { id: ':words', ...wordsOf(edge), draws }, at: -1, marked: null }
  }
  if (stage !== 'card') return { card: null, at, marked: null }
  const { id, press } = marks[at] ?? openMark(props.open, false)
  return { card: cardAt(id, props, shown, press), at, marked: at }
}

/** Tells what is drawn in its room, each time that changes. */
function useDraws(
  { edge, draws }: Pick<ShelfProps, 'edge' | 'draws'>,
  now: { readonly stage: Stage; readonly pane: Pane | null; readonly live: boolean },
  { count, specks, middle, first }: Full,
  { deep, long }: Room,
): void {
  const { stage, pane, live } = now
  useEffect(() => {
    const full = { count, specks, middle, first: first ?? 0 }
    draws?.(partsOf(edge, { stage, pane, live }, full, { deep, long }))
  }, [draws, edge, stage, pane, live, count, specks, first, deep, long, middle])
}

/** What stands on it, and where. */
function useLaid(
  props: ShelfProps,
  now: { readonly stage: Stage; readonly pointed: string | null },
) {
  const { items, edge, call = null, chat = null } = props
  const words = useWords(chat === null ? call : null)
  const shown = onShelf(items.filter(({ id }) => call === null || id !== call.of))
  const marks = marksOf(props, shown)
  const own = roomOf(edge)
  const room = props.room ?? { ...own, middle: own.long / 2 }
  const specks = call === null ? Math.max(1, shown.length) : 0
  const first = call === null ? 0 : marks.length - shown.length - 1
  const full = { count: marks.length, specks, middle: room.middle, first }
  const beside = besideOf(props, shown, marks, { ...now, words })
  // What is said stands by the bar itself, and not by a mark.
  const at = beside.at < 0 ? room.middle : markAt(1, beside.at, full).along
  const isAsked = shown.some(({ is }) => is === 'asks')
  return { marks, room, full, beside, at, isAsked }
}

export function Shelf(props: ShelfProps) {
  const { edge, call = null, chat = null } = props
  const { stage, by, pointed, points, goes } = useStays(props)
  const { marks, room, full, beside, at, isAsked } = useLaid(props, { stage, pointed })
  const [pane, setPane] = useState<Pane | null>(null)
  const open = useGrown(stage !== 'rest', pane !== null)
  const live = useGrown(call !== null)
  const isBar = call !== null && stage === 'rest'
  const box = useRef<HTMLElement>(null)
  useLoud(box, call?.loud)
  useDraws(props, { stage, pane, live: call !== null }, full, room)
  return (
    <nav
      ref={box}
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
      <Body open={open} live={live} edge={edge} full={full} room={room} enter={by.comes} />
      <ShelfPane
        card={beside.card}
        chat={chat?.draws ?? null}
        at={at}
        from={isBar ? FROM.live : FROM.open}
        edge={edge}
        room={room}
        enter={by.comes}
        stands={setPane}
      />
      {call === null ? null : (
        <Live
          call={call}
          open={open}
          live={live}
          edge={edge}
          middle={room.middle}
          deep={room.deep}
          isAsked={isAsked}
        />
      )}
      {marks.map((mark, index) => (
        <One
          key={mark.id}
          open={open}
          edge={edge}
          full={full}
          deep={room.deep}
          at={index}
          mark={mark}
          isPointed={index === beside.marked}
          points={points(mark.id)}
          press={goes(mark.press)}
        />
      ))}
    </nav>
  )
}
