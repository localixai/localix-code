/**
 * The card of the session that is pointed at on the shelf (`shelf.tsx`): its name, how it stands and its last words. It is one card that travels along the
 * shelf, its tip on the mark, while what it says is changed for the next in place; it comes out of the shelf's side and goes back to it.
 */
import {
  AnimatePresence,
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'motion/react'
import { useEffect, useRef, useState } from 'react'

import { MOTION } from '../motion/transitions.ts'
import type { Edge, ShelfItem } from './shelf-item.ts'
import { WORDS } from './shelf-item.ts'
import { CARD, cardOf, isUpright } from './shelf-room.ts'
import { cardMiddle, cardPath, LAID, placed, TIP } from './shelf-shape.ts'

/** How far it comes from, toward the edge. */
const COMES = 10

/** What it says, changed for the next in place. */
const Told = ({ item: said }: { readonly item: ShelfItem | undefined }) => (
  <AnimatePresence initial={false} mode="popLayout">
    {said === undefined ? null : (
      <motion.span
        key={said.id}
        className="lx-shelf-words"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={MOTION.fade}
      >
        <span className="lx-shelf-name">{said.name}</span>
        <span className="lx-shelf-is" data-is={said.is}>
          {WORDS[said.is]}
        </span>
        <span className="lx-shelf-says">{said.says}</span>
      </motion.span>
    )}
  </AnimatePresence>
)

interface CardProps {
  /** None, and it is away. */
  readonly item: ShelfItem | undefined
  /** Where along the edge that one's mark is. */
  readonly at: number
  readonly edge: Edge
  readonly room: { readonly deep: number; readonly long: number }
  readonly enter: () => void
  readonly press: () => void
}

export function ShelfCard({ item, at, edge, room, enter, press }: CardProps) {
  const still = useReducedMotion() ?? false
  const isThere = item !== undefined
  // What it said last stays in it as it goes.
  const [last, setLast] = useState(item)
  if (item !== undefined && item !== last) setLast(item)
  const said = item ?? last
  const along = useSpring(at, MOTION.glide)
  const was = useRef(isThere)
  useEffect(() => {
    // One that only comes has nowhere to travel from.
    if (still || !was.current) along.jump(at)
    else along.set(at)
    was.current = isThere
  }, [along, at, still, isThere])
  const { deep, long } = cardOf(edge)
  const outline = useTransform(along, (points) =>
    cardPath({ points, middle: cardMiddle(points, long, room.long), from: CARD.from, deep, long }),
  )
  const path = useRef<SVGPathElement>(null)
  useMotionValueEvent(outline, 'change', (d) => path.current?.setAttribute('d', d))
  const corner = (points: number) => {
    const from = cardMiddle(points, long, room.long) - long / 2
    const [a, b] = [
      placed[edge](CARD.from + TIP, from, room.deep),
      placed[edge](CARD.from + deep, from + long, room.deep),
    ]
    return {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      width: Math.abs(a.x - b.x),
      height: Math.abs(a.y - b.y),
    }
  }
  const x = useTransform(along, (points) => corner(points).x)
  const y = useTransform(along, (points) => corner(points).y)
  const { width, height } = corner(at)
  const out = placed[edge](0, 0, 0)
  const back = placed[edge](-COMES, 0, 0)
  const size = isUpright(edge)
    ? { width: room.deep, height: room.long }
    : { width: room.long, height: room.deep }
  return (
    <motion.div
      className="lx-shelf-card"
      data-there={isThere || undefined}
      style={size}
      initial={false}
      animate={
        isThere ? { opacity: 1, x: 0, y: 0 } : { opacity: 0, x: back.x - out.x, y: back.y - out.y }
      }
      transition={still ? { duration: 0 } : isThere ? MOTION.glide : MOTION.out}
    >
      <svg className="lx-shelf-body" {...size} aria-hidden="true">
        <path ref={path} d={outline.get()} transform={LAID[edge](room.deep)} />
      </svg>
      <motion.button
        type="button"
        className="lx-shelf-told"
        tabIndex={-1}
        style={{ x, y, width, height }}
        onPointerEnter={enter}
        onClick={press}
      >
        <Told item={said} />
      </motion.button>
    </motion.div>
  )
}
