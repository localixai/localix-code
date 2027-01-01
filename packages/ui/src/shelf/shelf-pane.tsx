/**
 * What stands beside the shelf (`shelf.tsx`) and is one body with it: the card of the session that is pointed at, and the chat itself once that is opened. It is one pane that
 * comes out of the shelf's side as a drop does, travels along with the pointer, its tip on the mark, and pours from a card's size to a chat's and back; a chat that grows keeps
 * its foot, where the person writes. What is in it lies still in its place, and the pane is drawn off it, so no word moves while it opens.
 */
import {
  animate,
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from 'motion/react'
import type { MotionValue, Transition } from 'motion/react'
import { useMotionValueEvent } from 'motion/react'
import type { ReactNode, RefObject } from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import type { Edge } from '../lib/screen-edge.ts'
import { MOTION } from '../motion/transitions.ts'
import type { Pane, Room } from './shelf-room.ts'
import { chatPane, paneBox, SEED, sizeOf } from './shelf-room.ts'
import { cardMiddle, cardPath, chatMiddle, LAID } from './shelf-shape.ts'

/** So long a chat that has just come finds its size: until then it is level with its mark, and then its foot stays. */
const SETTLES_MS = 600
/** What is in it is seen once there is room for it, and is gone before it shuts. */
const SEEN = { ...MOTION.fade, duration: 0.24, delay: 0.1 }
const GONE = { ...MOTION.out, duration: 0.09 }

/** A card: whose it is, how deep and how long, its tip with it, and what is in it. */
export interface PaneCard {
  readonly id: string
  /** It is as large as what is in it, and those are only until that is laid out. */
  readonly isNatural?: boolean
  readonly deep: number
  readonly long: number
  readonly draws: ReactNode
}

interface PaneProps {
  /** The card; null with an open chat, or with nothing beside the shelf. */
  readonly card: PaneCard | null
  /** The open chat. */
  readonly chat: ReactNode
  /** Where along the edge the mark is that it is of. */
  readonly at: number
  /** Where its tip is, inward from the edge. */
  readonly from: number
  readonly edge: Edge
  readonly room: Room
  readonly enter: () => void
  /** Hears where it stands as it has come to rest; null, nowhere. */
  readonly stands: (pane: Pane | null) => void
}

/** The chat's own size, as it is laid out. */
function useSize(of: string | null) {
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ readonly width: number; readonly height: number } | null>(null)
  useLayoutEffect(() => {
    const node = box.current
    if (of === null || node === null) return setSize(null)
    const tell = () => {
      const { offsetWidth: width, offsetHeight: height } = node
      setSize((was) => (was?.width === width && was.height === height ? was : { width, height }))
    }
    tell()
    const watch = new ResizeObserver(tell)
    watch.observe(node)
    return () => watch.disconnect()
  }, [of])
  return { box, size }
}

/** Where it is to stand: level with its mark, and a chat that has settled by its foot. */
function useTarget(
  { card, chat, at, from, edge, room }: PaneProps,
  size: ReturnType<typeof useSize>['size'],
) {
  const foot = useRef<{ readonly since: number; at: number; by: number } | null>(null)
  const was = useRef<Pane | null>(null)
  // A chat that is not laid out yet has the place of the card it pours out of.
  const isNatural = chat !== null || card?.isNatural === true
  if (chat !== null && size === null) return was.current
  if (size === null || !isNatural) {
    foot.current = null
    was.current = null
    if (card === null) return null
    const { deep, long } = card
    was.current = { from, deep, long, middle: cardMiddle(at, long, room.long) }
    return was.current
  }
  const { deep, long } = chatPane(edge, size)
  foot.current ??= { since: Date.now(), at: 0, by: at }
  // Dragged, the shelf takes the chat along.
  if (foot.current.by !== at) foot.current = { since: Date.now(), at: 0, by: at }
  const isSettled = Date.now() - foot.current.since > SETTLES_MS
  const middle = chatMiddle(at, {
    long,
    room: room.long - (room.dock ?? 0),
    foot: isSettled ? foot.current.at : null,
  })
  foot.current.at = middle + long / 2
  return { from, deep, long, middle }
}

type Springs = {
  readonly [K in 'points' | 'middle' | 'from' | 'deep' | 'long']: MotionValue<number>
}

/** One set of springs moves all of it; what only comes begins small, at the mark it is of. */
function useSprings(at: number, from: number, target: Pane | null): Springs {
  const still = useReducedMotion() ?? false
  const springs: Springs = {
    points: useMotionValue(at),
    middle: useMotionValue(at),
    from: useMotionValue(from),
    deep: useMotionValue<number>(SEED.deep),
    long: useMotionValue<number>(SEED.long),
  }
  const was = useRef(false)
  const { middle = at, deep = SEED.deep, long = SEED.long } = target ?? {}
  const isThere = target !== null
  useEffect(() => {
    const isNew = isThere && !was.current
    was.current = isThere
    if (isNew) {
      springs.points.jump(at)
      springs.middle.jump(at)
      springs.from.jump(from)
      springs.deep.jump(SEED.deep)
      springs.long.jump(SEED.long)
    }
    const how = isThere ? MOTION.pour : MOTION.drawn
    const goes = (value: MotionValue<number>, to: number, by: Transition = how): void => {
      if (still) value.jump(to)
      else void animate(value, to, by)
    }
    if (isThere) goes(springs.points, at, MOTION.glide)
    // The body beside it is on a spring of its own, which this goes along with.
    goes(springs.from, from, MOTION.unfold)
    // As it goes it is taken back into the shelf where it points.
    goes(springs.middle, isThere ? middle : springs.points.get())
    goes(springs.deep, deep)
    goes(springs.long, long)
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [at, from, middle, deep, long, isThere, still])
  return springs
}

/** What is in the pane, lying in the room where the pane will be once it has come to rest. */
function Lies(props: {
  readonly box: { readonly x: MotionValue<number>; readonly y: MotionValue<number> }
  readonly at: {
    readonly x: number
    readonly y: number
    readonly width: number
    readonly height: number
  }
  readonly children: ReactNode
}) {
  const { box, at, children } = props
  const x = useTransform(box.x, (value) => at.x - value)
  const y = useTransform(box.y, (value) => at.y - value)
  return (
    <motion.div
      className="lx-shelf-lies"
      style={{ x, y, width: at.width, height: at.height }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: SEEN }}
      exit={{ opacity: 0, transition: GONE }}
    >
      {children}
    </motion.div>
  )
}

/** The pane's outline and the box of what is in it, both read from the springs at each frame. */
function useDrawn(springs: Springs, edge: Edge, room: Room) {
  const all = [springs.points, springs.middle, springs.from, springs.deep, springs.long]
  const path = useRef<SVGPathElement>(null)
  const outline = useTransform(
    all,
    ([points = 0, middle = 0, tip = 0, deep = 0, long = 0]: number[]) =>
      cardPath({ points, middle, from: tip, deep, long }),
  )
  useMotionValueEvent(outline, 'change', (d) => path.current?.setAttribute('d', d))
  const of = (side: 'x' | 'y' | 'width' | 'height') => () =>
    paneBox(
      edge,
      {
        middle: springs.middle.get(),
        from: springs.from.get(),
        deep: springs.deep.get(),
        long: springs.long.get(),
      },
      room,
    )[side]
  const box = {
    x: useTransform(all, of('x')),
    y: useTransform(all, of('y')),
    width: useTransform(all, of('width')),
    height: useTransform(all, of('height')),
  }
  return { path, outline, box }
}

type LiesAt = Omit<Parameters<typeof Lies>[0], 'children'>

/** The card, or the chat in its place: the one fades as the other comes. */
function Inside({
  card,
  chat,
  laid,
  ...lies
}: LiesAt &
  Pick<PaneProps, 'card' | 'chat'> & { readonly laid: RefObject<HTMLDivElement | null> }) {
  const isNatural = card?.isNatural === true
  return (
    <AnimatePresence initial={false}>
      {card === null || chat !== null ? null : (
        <Lies key={`${card.id} ${isNatural}`} {...lies}>
          {isNatural ? (
            <div ref={laid} className="lx-shelf-natural">
              {card.draws}
            </div>
          ) : (
            card.draws
          )}
        </Lies>
      )}
      {chat === null ? null : (
        <Lies key=":chat" {...lies}>
          <div ref={laid} className="lx-shelf-chat">
            {chat}
          </div>
        </Lies>
      )}
    </AnimatePresence>
  )
}

/** What its size is measured of: the chat, or a card as large as what is in it; null, it is given. */
const measured = (card: PaneCard | null, chat: ReactNode): string | null => {
  if (chat !== null) return card?.id ?? 'chat'
  return card?.isNatural === true ? card.id : null
}

export function ShelfPane(props: PaneProps) {
  const { card, chat, edge, room, enter, at, from, stands } = props
  const { box: laid, size } = useSize(measured(card, chat))
  const target = useTarget(props, size)
  const { path, outline, box } = useDrawn(useSprings(at, from, target), edge, room)
  const isThere = target !== null
  const { middle, deep, long } = target ?? { middle: 0, deep: 0, long: 0 }
  useEffect(() => {
    stands(isThere ? { middle, from, deep, long } : null)
  }, [stands, isThere, middle, from, deep, long])
  const rest = paneBox(edge, { middle, from, deep, long }, room)
  const whole = sizeOf(edge, room)
  return (
    <motion.div
      className="lx-shelf-card"
      data-there={isThere || undefined}
      data-chat={chat !== null || undefined}
      style={whole}
      initial={false}
      animate={{ opacity: isThere ? 1 : 0 }}
      transition={isThere ? { duration: 0.07 } : { duration: 0.06, delay: 0.2 }}
    >
      <svg className="lx-shelf-body" {...whole} aria-hidden="true">
        <path
          ref={path}
          d={outline.get()}
          transform={LAID[edge](room.deep)}
          onPointerEnter={enter}
        />
      </svg>
      <motion.div className="lx-shelf-says-in" style={box} onPointerEnter={enter}>
        <Inside card={card} chat={chat} laid={laid} box={box} at={rest} />
      </motion.div>
    </motion.div>
  )
}
