/**
 * The card of the session that is pointed at on the shelf (`shelf.tsx`): its name, how it stands and its last words, a question's answers under them, and the way to
 * end its work. It is one card that travels along the shelf, its tip on the mark, and grows for a question, while what it says is changed
 * for the next in place; it comes out of the shelf's side and goes back to it.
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

import { IconButton } from '../controls/button.tsx'
import { MOTION } from '../motion/transitions.ts'
import type { Edge } from '../lib/screen-edge.ts'
import type { ShelfItem } from './shelf-item.ts'
import { WORDS } from './shelf-item.ts'
import { CARD, cardOf, sizeOf } from './shelf-room.ts'
import { cardMiddle, cardPath, LAID, placed, TIP } from './shelf-shape.ts'

/** How far it comes from, toward the edge. */
const COMES = 10
/** In so many seconds its words have given way to the next. */
const LEAVES_S = 0.07

interface ToldProps {
  readonly item: ShelfItem
  readonly press: () => void
}

/** What it says. A press anywhere on the words leads to the chat; the buttons are their own. */
const Told = ({ item, press }: ToldProps) => (
  <motion.div
    className="lx-shelf-told"
    initial={{ opacity: 0 }}
    // The words before are gone by then: two at once are read as neither.
    animate={{ opacity: 1, transition: { ...MOTION.fade, delay: LEAVES_S } }}
    exit={{ opacity: 0, transition: { duration: LEAVES_S } }}
  >
    <div className="lx-shelf-top">
      <button type="button" className="lx-shelf-words" tabIndex={-1} onClick={press}>
        <span className="lx-shelf-name">{item.name}</span>
        {item.stop === undefined ? (
          <span className="lx-shelf-is" data-is={item.is}>
            {WORDS[item.is]}
          </span>
        ) : (
          <span className="lx-shelf-gap" />
        )}
        <span className="lx-shelf-says">{item.says}</span>
      </button>
      {item.stop === undefined ? null : (
        <span className="lx-shelf-stop">
          <IconButton icon="stop" size="sm" label={`Stop ${item.name}`} onClick={item.stop} />
        </span>
      )}
    </div>
    {item.answers === undefined ? null : (
      <div className="lx-shelf-answers">
        <button type="button" className="lx-shelf-answer" onClick={() => item.answers?.say(false)}>
          Don’t
        </button>
        <button
          type="button"
          className="lx-shelf-answer"
          data-yes=""
          onClick={() => item.answers?.say(true)}
        >
          {item.answers.yes}
        </button>
      </div>
    )}
  </motion.div>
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

/** Where it stands and how large it is, as springs have them: one that only comes has nowhere to travel from. */
function useTravels({ item, at, edge, room }: CardProps) {
  const still = useReducedMotion() ?? false
  const isThere = item !== undefined
  const asks = item?.answers === undefined ? 0 : 1
  const [along, grown] = [useSpring(at, MOTION.glide), useSpring(asks, MOTION.glide)]
  const was = useRef(isThere)
  useEffect(() => {
    const isNew = still || !was.current
    was.current = isThere
    // As it goes it stays as it was.
    if (!isThere) return
    for (const [value, to] of [
      [along, at],
      [grown, asks],
    ] as const)
      if (isNew) value.jump(to)
      else value.set(to)
  }, [along, grown, at, asks, still, isThere])
  const both = [along, grown]
  const outline = useTransform(both, ([points = 0, share = 0]: number[]) => {
    const { deep, long } = cardOf(edge, share)
    return cardPath({
      points,
      middle: cardMiddle(points, long, room.long),
      from: CARD.from,
      deep,
      long,
    })
  })
  const box = (points: number, share: number) => {
    const { deep, long } = cardOf(edge, share)
    const from = cardMiddle(points, long, room.long) - long / 2
    const near = placed[edge](CARD.from + TIP, from, room.deep)
    const far = placed[edge](CARD.from + deep, from + long, room.deep)
    return {
      x: Math.min(near.x, far.x),
      y: Math.min(near.y, far.y),
      width: Math.abs(near.x - far.x),
      height: Math.abs(near.y - far.y),
    }
  }
  const of =
    (side: keyof ReturnType<typeof box>) =>
    ([points = 0, share = 0]: number[]) =>
      box(points, share)[side]
  return {
    outline,
    place: {
      x: useTransform(both, of('x')),
      y: useTransform(both, of('y')),
      width: useTransform(both, of('width')),
      height: useTransform(both, of('height')),
    },
  }
}

export function ShelfCard(props: CardProps) {
  const { item, edge, room, enter, press } = props
  const still = useReducedMotion() ?? false
  const isThere = item !== undefined
  // What it said last stays in it as it goes.
  const [last, setLast] = useState(item)
  if (item !== undefined && item !== last) setLast(item)
  const said = item ?? last
  const { outline, place } = useTravels(props)
  const path = useRef<SVGPathElement>(null)
  useMotionValueEvent(outline, 'change', (d) => path.current?.setAttribute('d', d))
  const [out, back] = [placed[edge](0, 0, 0), placed[edge](-COMES, 0, 0)]
  const away = { opacity: 0, x: back.x - out.x, y: back.y - out.y }
  const size = sizeOf(edge, room)
  return (
    <motion.div
      className="lx-shelf-card"
      data-there={isThere || undefined}
      style={size}
      initial={false}
      animate={isThere ? { opacity: 1, x: 0, y: 0 } : away}
      transition={still ? { duration: 0 } : isThere ? MOTION.glide : MOTION.out}
    >
      <svg className="lx-shelf-body" {...size} aria-hidden="true">
        <path
          ref={path}
          d={outline.get()}
          transform={LAID[edge](room.deep)}
          onPointerEnter={enter}
        />
      </svg>
      <motion.div className="lx-shelf-says-in" style={place} onPointerEnter={enter}>
        <AnimatePresence initial={false} mode="popLayout">
          {said === undefined ? null : <Told key={said.id} item={said} press={press} />}
        </AnimatePresence>
      </motion.div>
    </motion.div>
  )
}
