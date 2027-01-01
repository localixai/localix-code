/**
 * The chat made small, folded to the edge of the screen (docs/ui.md "Over other apps"): a sliver with a speck for each session, which grows, as the
 * pointer comes to it, into a shelf of their marks, and a card of the one that is pointed at, which travels along with the pointer. It is black whatever
 * the theme, as the edge of the screen is that it grows out of. One spring moves all of it: the outline, the marks and how much of them is seen are read from the same number at each
 * frame, so nothing arrives before anything else. The window it stands in is as large as it gets (`shelf-room.ts`), and is never resized.
 */
import type { MotionValue } from 'motion/react'
import {
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'motion/react'
import { useEffect, useRef, useState } from 'react'

import { Icon } from '../icons/icon.tsx'
import { SessionMark } from '../controls/session-mark.tsx'
import { MOTION } from '../motion/transitions.ts'
import { ShelfCard } from './shelf-card.tsx'
import type { Edge, ShelfItem, Stage, Standing } from './shelf-item.ts'
import { onShelf, WORDS } from './shelf-item.ts'
import { bodyAt, markAt, roomOf, isUpright } from './shelf-room.ts'
import { bodyPath, LAID, placed } from './shelf-shape.ts'
import { ShelfStage } from './shelf-stage.ts'

/** The last along the edge is no session, but the way to the chat. */
const OPEN = ':open'

const share = (from: number, to: number) => (open: number) =>
  Math.min(1, Math.max(0, (open - from) / (to - from)))

/** How it stands, by a ring round its mark: a part of one that turns, a whole one, or a whole one that is quiet. */
const Ring = ({ is }: { readonly is: Standing }) => (
  <svg className="lx-shelf-ring" data-is={is} viewBox="0 0 38 38" aria-hidden="true">
    <circle cx="19" cy="19" r="17" pathLength="100" />
    <circle cx="19" cy="19" r="17" pathLength="100" />
  </svg>
)

interface Stands {
  readonly open: MotionValue<number>
  readonly edge: Edge
  readonly at: number
  readonly count: number
  readonly room: { readonly deep: number; readonly long: number }
}

/** Where a mark is at this moment, and how much of it is there. */
function usePlace({ open, edge, at, count, room }: Stands) {
  const spot = (value: number) => {
    const { across, along } = markAt(value, at, count, room.long)
    return placed[edge](across, along, room.deep)
  }
  const x = useTransform(open, (value) => spot(value).x)
  const y = useTransform(open, (value) => spot(value).y)
  // The specks are gone before the marks are there, and the marks grow as the body does.
  return {
    x,
    y,
    speck: useTransform(open, (value) => 1 - share(0.05, 0.35)(value)),
    mark: useTransform(open, share(0.3, 0.85)),
    scale: useTransform(open, (value) => 0.5 + 0.5 * Math.min(1.06, Math.max(0, value))),
  }
}

interface OneProps extends Stands {
  readonly item: ShelfItem | null
  readonly isPointed: boolean
  readonly points: () => void
  readonly press: () => void
}

/** A session on the shelf; null, the way to the chat. */
function One({ item, isPointed, points, press, ...stands }: OneProps) {
  const { x, y, speck, mark, scale } = usePlace(stands)
  const name = item === null ? 'Open Chat' : `${item.name}: ${WORDS[item.is]}`
  return (
    <motion.button
      type="button"
      className="lx-shelf-one"
      data-pointed={isPointed || undefined}
      style={{ x, y }}
      aria-label={name}
      onPointerEnter={points}
      onFocus={points}
      onClick={press}
    >
      {item === null ? null : (
        <motion.span className="lx-shelf-speck" data-is={item.is} style={{ opacity: speck }} />
      )}
      <motion.span className="lx-shelf-mark" style={{ opacity: mark, scale }}>
        {item === null ? (
          <Icon name="chat" size={17} />
        ) : (
          <>
            <Ring is={item.is} />
            <SessionMark {...item.led} size={17} />
          </>
        )}
      </motion.span>
    </motion.button>
  )
}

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

/** The stage as it is now, and what the pointer and the keys do to it. */
function useStage(held: Stage | undefined) {
  const [stage, setStage] = useState<Stage>('rest')
  const [by] = useState(() => new ShelfStage(setStage))
  useEffect(() => by.ends, [by])
  return { stage: held ?? stage, by }
}

export interface ShelfProps {
  readonly items: readonly ShelfItem[]
  readonly edge: Edge
  /** Goes to that session, over the app in front. */
  readonly pick: (id: string) => void
  /** Opens the chat that is open now. */
  readonly open: () => void
  /** The stage it is held at, in a frame of the catalogue. */
  readonly held?: Stage
}

export function Shelf({ items, edge, pick, open: opens, held }: ShelfProps) {
  const { stage, by } = useStage(held)
  const [pointed, setPointed] = useState<string | null>(null)
  const shown = onShelf(items)
  const count = shown.length + 1
  const room = roomOf(edge, count)
  const open = useOpen(stage !== 'rest')
  const outline = useTransform(open, (value) => bodyPath(bodyAt(value, count, room.long)))
  const path = useRef<SVGPathElement>(null)
  useMotionValueEvent(outline, 'change', (d) => path.current?.setAttribute('d', d))
  const at = Math.max(
    0,
    shown.findIndex(({ id }) => id === pointed),
  )
  const told = pointed === OPEN ? undefined : shown[at]
  const points = (id: string) => () => {
    setPointed(id)
    by.stays()
  }
  const goes = (act: () => void) => () => {
    if (stage === 'rest') return by.opens()
    by.folds()
    return act()
  }
  const size = isUpright(edge)
    ? { width: room.deep, height: room.long }
    : { width: room.long, height: room.deep }
  const stands = { open, edge, count, room }
  return (
    <nav
      className="lx-shelf"
      data-edge={edge}
      data-stage={stage}
      aria-label="Sessions"
      style={size}
      onPointerLeave={by.leaves}
      onFocus={(event) => (event.target.matches(':focus-visible') ? by.opens() : undefined)}
      onBlur={(event) =>
        event.currentTarget.contains(event.relatedTarget) ? undefined : by.leaves()
      }
      onKeyDown={(event) => (event.key === 'Escape' ? by.folds() : undefined)}
    >
      <svg className="lx-shelf-body" {...size} aria-hidden="true">
        <path
          ref={path}
          d={outline.get()}
          transform={LAID[edge](room.deep)}
          onPointerEnter={by.comes}
        />
      </svg>
      <ShelfCard
        item={stage === 'card' ? told : undefined}
        at={markAt(1, at, count, room.long).along}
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
          isPointed={stage === 'card' && item.id === told?.id}
          points={points(item.id)}
          press={goes(() => pick(item.id))}
        />
      ))}
      <One
        {...stands}
        at={count - 1}
        item={null}
        isPointed={stage === 'card' && pointed === OPEN}
        points={points(OPEN)}
        press={goes(opens)}
      />
    </nav>
  )
}
