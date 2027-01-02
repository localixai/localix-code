/**
 * The chat made small, folded to the edge of the screen (docs/ui.md "Over other apps"): a sliver that says at a glance what goes on (`shelf-digest.tsx`), which grows, as the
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
import type { Now } from './shelf-beside.tsx'
import { besideOf, isAct, marksOf } from './shelf-beside.tsx'
import { digestOf, ShelfDigest } from './shelf-digest.tsx'
import type { OnCall, ShelfItem, Stage } from './shelf-item.ts'
import { onShelf } from './shelf-item.ts'
import { Live, useLoud, useWords } from './shelf-live.tsx'
import { CALL, One } from './shelf-mark.tsx'
import { PANE, ShelfPane } from './shelf-pane.tsx'
import type { Full, Pane, Part, Room } from './shelf-room.ts'
import { bodyAt, FROM, markAt, partsOf, PITCH, roomOf, sizeOf, tallOf } from './shelf-room.ts'
import { bodyPath, LAID } from './shelf-shape.ts'
import { useHand } from './shelf-hand.ts'
import { useSettled } from './shelf-settled.ts'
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
  /** It waits for the person. */
  readonly asks?: boolean
}

/** The stage as it is now, which session it is at, and what the pointer, the keys and what comes do to it. */
function useStage(
  { held, isOpen }: { readonly held: Stage | undefined; readonly isOpen: boolean },
  news: News | null,
  dwells: (id: string) => void,
) {
  const [stage, setStage] = useState<Stage>('rest')
  const [pointed, setPointed] = useState<string | null>(null)
  /** It looks out by itself, and nobody is at it. */
  const [isPeeking, setPeeks] = useState(false)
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
    // Beside an open chat its mark says it, and the chat stays as it is.
    if (news === null || isOpen || !by.peeks(news.asks === true ? 'asks' : 'said')) return
    setPointed(news.id)
    setPeeks(true)
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [news, by])
  const now = isOpen ? 'card' : (held ?? stage)
  return {
    stage: now,
    /** Nobody is at it: the pointer has gone, and no keys are there. */
    isLeft: stage === 'rest',
    by,
    pointed,
    isPeeking,
    /** The pointer is over its body: what looked out by itself gives way to the marks. */
    comes: () => {
      setPeeks(false)
      by.comes()
    },
    /** It is over what stands beside that, which stays for as long. */
    holds: () => by.comes(),
    points: (id: string) => () => {
      setPeeks(false)
      setPointed(id)
      by.stays()
    },
    /** At rest it is too narrow to press one of them: a press opens it. */
    goes: (act: () => void) => () => (now === 'rest' ? by.opens() : act()),
  }
}

interface BodyProps {
  readonly open: MotionValue<number>
  readonly live: MotionValue<number>
  readonly busy: MotionValue<number>
  readonly edge: Edge
  readonly full: Full
  readonly room: Room
  readonly enter: () => void
}

/** The black of it, its outline read from the spring at each frame. */
function Body({ open, live, busy, edge, full, room, enter }: BodyProps) {
  const outline = useTransform([open, live, busy], ([wide = 0, bar = 0, tab = 0]: number[]) =>
    bodyPath(bodyAt(wide, full, { live: bar, busy: tab, edge })),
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
  /** That session is pressed. */
  readonly pick: (id: string) => void
  /** The way to a new session is pressed. */
  readonly begin: () => void
  /** The call they are on; null, none. */
  readonly call?: OnCall | null
  /** The session something has just come of that is for the person: it looks out with that by itself, once for each that is given. */
  readonly news?: News | null
  /** The chat that is open beside it, of that session, null the one that is no session yet; absent, none is. */
  readonly chat?: { readonly of: string | null; readonly draws: ReactNode } | null
  /** The pointer rests on that session's mark, or on the way to a new one (`NEW`): that chat is to be beside it. Null, the one the person is at, which a file is brought to. */
  readonly dwells?: (id: string | null) => void
  /** A file is being brought to it: it opens to that by itself, with the chat that is open now. */
  readonly isBrought?: boolean
  /** The pointer has gone from it and from the open chat. */
  readonly left?: () => void
  /** The place it stands in, and where along the edge its middle is; absent, as large as a card needs, and the middle of that. */
  readonly room?: Room & { readonly middle: number }
  /** Hears what is drawn in its room, each time that changes. */
  readonly draws?: (parts: readonly Part[]) => void
  /** The stage it is held at, in a frame of the catalogue. */
  readonly held?: Stage
}

/** The stage it is at, with the open chat as what stays there; who rests on a mark has its chat, and who leaves lets go of it. */
function useStays(props: ShelfProps) {
  const { items, held, news = null, chat = null, call = null, dwells, left, isBrought } = props
  const isOpen = chat !== null
  const wants = (id: string) => {
    if (isAct(id)) return
    // The voice of a call is its chat's.
    const of = id === CALL ? (call?.of ?? null) : id
    if (chat === null || of !== chat.of) dwells?.(of)
  }
  const stays = useStage({ held, isOpen }, news, wants)
  const { isLeft } = stays
  const wasAt = useRef(false)
  const wasOpen = useRef(isOpen)
  const { by } = stays
  useEffect(() => {
    // Put away under the pointer, it is not wanted back at once.
    if (wasOpen.current && !isOpen && !isLeft) by.folds()
    wasOpen.current = isOpen
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen])
  useEffect(() => {
    if (isBrought === undefined) return
    if (!isBrought) return by.leaves()
    const isOnMark = by.isTaken()
    by.opens()
    // Brought straight to a mark, it is for that one's chat.
    if (isOnMark) by.stays()
    else dwells?.(null)
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [isBrought])
  useEffect(() => {
    // A chat that is still on its way is let go of as well.
    if (isLeft && wasAt.current) left?.()
    wasAt.current = !isLeft
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [isLeft])
  const { isPeeking, pointed } = stays
  return {
    ...stays,
    /** A question of two buttons is answered there; of anything else the hand that comes to it has the chat. Beside a call's bar, words stay. */
    enters: () => {
      const isBar = stays.stage === 'rest'
      if (!isBar) stays.holds()
      const came = isPeeking && !isOpen ? items.find(({ id }) => id === pointed) : undefined
      const item = isBar ? call?.asks : came
      if (item === undefined || item.answers !== undefined) return
      if (isBar) by.opens()
      wants(item.id)
    },
  }
}

/** Tells what is drawn in its room, each time that changes. */
function useDraws(
  { edge, draws }: Pick<ShelfProps, 'edge' | 'draws'>,
  now: {
    readonly stage: Stage
    readonly pane: Pane | null
    readonly live: boolean
    readonly busy: boolean
  },
  { count, middle, first, notch = null }: Full,
  { deep, long }: Room,
): void {
  const { stage, pane, live, busy } = now
  useEffect(() => {
    const full = { count, middle, first: first ?? 0, notch }
    draws?.(partsOf(edge, { stage, pane, live, busy }, full, { deep, long }))
  }, [draws, edge, stage, pane, live, busy, count, first, deep, long, middle, notch])
}

/** What stands on it, and where. */
function useLaid(props: ShelfProps, now: Now) {
  const { items, edge, call = null, chat = null } = props
  const words = useWords(chat === null ? call : null)
  const of = call?.of ?? null
  const there = onShelf(items.filter(({ id }) => call === null || id !== of))
  const { shown, came } = useSettled(there, now.stage !== 'rest', of)
  const marks = marksOf(props, shown)
  const own = roomOf(edge)
  const room = props.room ?? { ...own, middle: own.long / 2 }
  const first = call === null ? 0 : marks.length - shown.length - 1
  // What has come since it was opened makes it longer at that end alone.
  const middle = room.middle - (came * PITCH) / 2
  const { notch = null } = room
  const full = { count: marks.length, middle, first, notch }
  const beside = besideOf(props, shown, marks, { ...now, words })
  // What is said stands by the bar itself, and not by a mark.
  const at = beside.at < 0 ? room.middle : markAt(1, beside.at, full).along
  const isAsked = shown.some(({ is }) => is === 'asks')
  return { marks, room, full, beside, at, isAsked, digest: call === null ? digestOf(shown) : null }
}

/** What was let go on a mark is for its chat, whose own place for that takes it. */
function puts(shelf: HTMLElement | null, dataTransfer: DataTransfer): void {
  const place = shelf?.querySelector(`${PANE} .lx-drop-zone`)
  place?.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
}

export function Shelf(props: ShelfProps) {
  const { edge, call = null, chat = null } = props
  const { stage, by, pointed, isPeeking, comes, enters, points, goes } = useStays(props)
  const { marks, room, full, beside, at, isAsked, digest } = useLaid(props, {
    stage,
    pointed,
    isPeeking,
  })
  const [pane, setPane] = useState<Pane | null>(null)
  const open = useGrown(stage !== 'rest', pane !== null)
  const live = useGrown(call !== null)
  const busy = useGrown(digest !== null)
  const isBar = call !== null && stage === 'rest'
  const box = useRef<HTMLElement>(null)
  useLoud(box, call?.loud)
  useHand(box, { enters, leaves: by.leaves })
  useDraws(props, { stage, pane, live: call !== null, busy: digest !== null }, full, room)
  return (
    <nav
      ref={box}
      className="lx-shelf"
      data-edge={edge}
      data-stage={stage}
      aria-label="Sessions"
      style={
        { ...sizeOf(edge, room), '--lx-shelf-tall': `${tallOf(edge, room)}px` } as CSSProperties
      }
      onFocus={(event) => (isByKeys(event) ? by.focused() : undefined)}
      onBlur={(event) =>
        event.currentTarget.contains(event.relatedTarget) ? undefined : by.leaves()
      }
      onKeyDown={(event) => (event.key === 'Escape' ? by.folds() : undefined)}
    >
      <Body open={open} live={live} busy={busy} edge={edge} full={full} room={room} enter={comes} />
      <ShelfPane
        card={beside.card}
        chat={chat?.draws ?? null}
        by={`${chat?.of} ${room.middle}`}
        at={at}
        from={(room.notch?.deep ?? 0) + (isBar ? FROM.live : FROM.open)}
        edge={edge}
        room={room}
        stands={setPane}
      />
      {call === null ? null : (
        <Live
          call={call}
          open={open}
          live={live}
          edge={edge}
          middle={room.middle}
          room={room}
          isAsked={isAsked}
        />
      )}
      {digest === null ? null : (
        <ShelfDigest digest={digest} open={open} edge={edge} middle={room.middle} room={room} />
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
          takes={
            chat !== null && index === beside.marked
              ? (brought) => puts(box.current, brought)
              : null
          }
        />
      ))}
    </nav>
  )
}
