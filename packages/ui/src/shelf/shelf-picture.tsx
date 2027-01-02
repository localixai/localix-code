/**
 * A screen in small with somebody's app on it and the shelf at one of its places, drawn by the shelf's own measures (`shelf-room.ts`), so the picture is what
 * is seen there: small to choose a place by, and large in the first steps, where a chat says something beside it. It moves as the real one does: it opens out of its edge, its marks come, and the chat pours out of them. Decorative: the words beside it say it.
 */
import type { MotionValue } from 'motion/react'
import { AnimatePresence, motion, usePresence, useReducedMotion, useTransform } from 'motion/react'
import { useEffect, useRef, useState } from 'react'

import type { Edge, ShelfPlace } from '../lib/screen-edge.ts'
import { edgeOf } from '../lib/screen-edge.ts'
import { MOTION } from '../motion/transitions.ts'
import { Picture } from '../welcome/pictures.tsx'
import { useGrown } from './shelf-grown.ts'
import { bodyAt, digestAt, FROM, markAt, SEED } from './shelf-room.ts'
import { bodyPath, cardPath, LAID, placed, TIP } from './shelf-shape.ts'

/** A screen of that size in the picture, with its menu bar; `share`: of the shelf's own size. */
interface Screen {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly bar: number
  readonly share: number
}

const LARGE: Screen = { x: 8, y: 6, width: 184, height: 108, bar: 10, share: 0.32 }
const SMALL: Screen = { x: 0, y: 0, width: 160, height: 120, bar: 10, share: 0.33 }
const COUNT = 3

/** Where the shelf is laid: the room it has there, and where that begins. */
function roomIn(place: ShelfPlace, { x, y, width, height, bar, share }: Screen) {
  const edge = edgeOf(place)
  const isUpright = edge === 'left' || edge === 'right'
  // The notch is as deep as the bar is, and up to the very edge.
  const notch = place === 'notch' ? { deep: (bar * 0.8) / share, long: 84 } : null
  const top = notch === null ? bar : 0
  const [wide, high] = [width / share, (height - top) / share]
  return {
    edge,
    notch,
    from: { x, y: y + top },
    deep: isUpright ? wide : high,
    middle: (isUpright ? high : wide) / 2,
  }
}

const isFlat = (edge: Edge): boolean => edge === 'top' || edge === 'bottom'

/** So much of a thing is there as `open` goes from the one share to the other. */
const share = (open: number, from: number, to: number): number =>
  Math.min(1, Math.max(0, (open - from) / (to - from)))

/** Where a point of the shelf's own measures is in the picture. */
type At = (across: number, along: number) => { readonly x: number; readonly y: number }

function laidIn(place: ShelfPlace, screen: Screen) {
  const { edge, notch, from, deep, middle } = roomIn(place, screen)
  const at: At = (across, along) => {
    const { x, y } = placed[edge](across, along, deep)
    return { x: from.x + x * screen.share, y: from.y + y * screen.share }
  }
  const lay = `translate(${from.x} ${from.y}) scale(${screen.share}) ${LAID[edge](deep)}`
  return { edge, notch, middle, at, lay, full: { count: COUNT, middle, notch } }
}
type Laid = ReturnType<typeof laidIn>

/** One of its marks, which comes out of the middle as the body opens, each a little after the one before; at a notch there is one on each side. */
function Mark({
  laid,
  open,
  index,
  size,
  look,
}: {
  readonly laid: Laid
  readonly open: MotionValue<number>
  readonly index: number
  readonly size: number
  readonly look: string
}) {
  const { edge, middle, notch, full } = laid
  const spot = (value: number) => {
    const beside = notch === null ? undefined : digestAt(edge, middle, notch)[index]
    const { across, along } = beside ?? markAt(value, index, full)
    return laid.at(across, along)
  }
  const cx = useTransform(open, (value) => spot(value).x)
  const cy = useTransform(open, (value) => spot(value).y)
  const r = useTransform(
    open,
    (value) => size * share(value, 0.35 + index * 0.12, 0.75 + index * 0.12),
  )
  return <motion.circle className={look} cx={cx} cy={cy} r={r} />
}

/** As far as one that is not chosen is open in its tile: enough to be seen there, and with no marks. */
const TILE_SHUT = 0.55

/** The shelf as far as it is `open`; shut it goes into its edge, or, where it never `folds`, is smaller and has no marks. */
function Shelf({
  laid,
  open,
  size,
  look,
  lens,
  folds,
}: {
  readonly laid: Laid
  readonly open: MotionValue<number>
  readonly size: number
  readonly look: string
  readonly lens: number
  readonly folds: boolean
}) {
  const { edge, notch, middle, at, lay, full } = laid
  const least = folds ? 0 : TILE_SHUT
  // At the notch it is drawn as it is seen there nearly always: no deeper than that, on both sides of it.
  const body = (value: number) =>
    notch === null
      ? bodyAt(least + (1 - least) * value, full, { edge })
      : bodyAt(0, full, { edge, busy: folds ? value : 0.4 + 0.6 * value })
  const outline = useTransform(open, (value) => bodyPath(body(value)))
  const { x, y } = at((notch?.deep ?? 0) / 2, middle)
  return (
    <>
      <motion.path className="lx-pic-mark" d={outline} transform={lay} />
      {notch === null ? null : <circle className="lx-pic-lens" cx={x} cy={y} r={lens} />}
      {Array.from({ length: notch === null ? COUNT : 2 }, (_, index) => (
        <Mark
          key={index}
          laid={laid}
          open={open}
          index={index}
          size={notch === null ? size : size * 0.75}
          look={look}
        />
      ))}
    </>
  )
}

/** The chat beside it, which pours out of the mark in the middle as far as it is `out`, and says something once it is there. */
function Chat({ laid, out }: { readonly laid: Laid; readonly out: MotionValue<number> }) {
  const { edge, notch, middle, at, lay } = laid
  const size = isFlat(edge) ? { deep: 104, long: 210 } : { deep: 184, long: 96 }
  const from = notch === null ? FROM.open : notch.deep + 4
  const outline = useTransform(out, (value) =>
    cardPath({
      points: middle,
      middle,
      from,
      deep: SEED.deep + (size.deep - SEED.deep) * value,
      long: SEED.long + (size.long - SEED.long) * value,
    }),
  )
  const seen = useTransform(out, (value) => share(value, 0.02, 0.2))
  const said = useTransform(out, (value) => share(value, 0.6, 0.95))
  const { x, y } = at(from + TIP + (size.deep - TIP) / 2, middle)
  return (
    <motion.g style={{ opacity: seen }}>
      <motion.path className="lx-pic-mark" d={outline} transform={lay} />
      <motion.g style={{ opacity: said }}>
        {[22, 36].map((long, index) => (
          <line
            key={long}
            className="lx-pic-said"
            x1={x - 20}
            x2={x - 20 + long}
            y1={y - 5 + index * 10}
            y2={y - 5 + index * 10}
          />
        ))}
      </motion.g>
    </motion.g>
  )
}

/** Where the lines on the screen stand, as shares of it: in the middle of what the shelf leaves, or, with a chat beside that, clear of both. */
const LINES: {
  readonly [K in 'alone' | 'says']: { readonly [E in Edge]: readonly [number, number] }
} = {
  alone: { left: [0.6, 0.38], right: [0.4, 0.38], top: [0.5, 0.48], bottom: [0.5, 0.28] },
  says: { left: [0.72, 0.38], right: [0.28, 0.38], top: [0.5, 0.66], bottom: [0.5, 0.17] },
}
const LENGTHS = [0.32, 0.26, 0.3, 0.18] as const

/** What is on the screen: its menu bar, and a few lines of somebody's. */
function App(props: {
  readonly place: ShelfPlace
  readonly screen: Screen
  readonly says: boolean
}) {
  const { place, screen, says } = props
  const { x, y, width, height, bar } = screen
  const edge = edgeOf(place)
  const [middle, begins] = LINES[says ? 'says' : 'alone'][edge]
  const isShort = says && isFlat(edge)
  const moves = useReducedMotion() === true ? { duration: 0 } : MOTION.glide
  return (
    <>
      <line className="lx-pic-faint" x1={x} x2={x + width} y1={y + bar} y2={y + bar} />
      <motion.g
        initial={false}
        animate={{ x: x + width * (middle - LENGTHS[0] / 2), y: y + height * begins }}
        transition={moves}
      >
        {LENGTHS.map((long, index) => (
          <line
            key={long}
            className="lx-pic-code"
            data-gone={(isShort && index === LENGTHS.length - 1) || undefined}
            x1={0}
            x2={width * long}
            y1={height * index * 0.11}
            y2={height * index * 0.11}
          />
        ))}
      </motion.g>
    </>
  )
}

/** When what comes begins: the first time after the screen has drawn itself, and then as the last one goes. */
const BEGINS_MS = { first: 750, next: 130 } as const
/** The chat comes out once the marks are there. */
const SAYS_MS = 260
/** Until then it is back in its edge. */
const GOES_MS = 380

/** The shelf at one place of the large picture: it grows out of the edge, its marks come and its chat pours out; as another place is chosen it all goes back. */
function Comes({ place, isFirst }: { readonly place: ShelfPlace; readonly isFirst: boolean }) {
  const [isThere, goes] = usePresence()
  const [step, setStep] = useState(0)
  const [begins] = useState(BEGINS_MS[isFirst ? 'first' : 'next'])
  useEffect(() => {
    if (!isThere) {
      const gone = setTimeout(goes, GOES_MS)
      return () => clearTimeout(gone)
    }
    const timers = [begins, begins + SAYS_MS].map((ms, at) => setTimeout(() => setStep(at + 1), ms))
    return () => timers.forEach(clearTimeout)
  }, [isThere, goes, begins])
  const open = useGrown(isThere && step > 0, true)
  const out = useGrown(isThere && step > 1)
  const seen = useTransform(open, (value) => share(value, 0, 0.12))
  const laid = laidIn(place, LARGE)
  const size = 11 * LARGE.share
  return (
    <motion.g style={{ opacity: seen }}>
      <Shelf laid={laid} open={open} size={size} look="lx-pic-on" lens={4 * LARGE.share} folds />
      <Chat laid={laid} out={out} />
    </motion.g>
  )
}

/** Large, in the first steps: the screen draws itself in as it is first seen, and the shelf comes to whichever place is chosen. */
export function ShelfScene({ place }: { readonly place: ShelfPlace }) {
  const { x, y, width, height } = LARGE
  const first = useRef(true)
  useEffect(() => {
    first.current = false
  }, [])
  return (
    <Picture box={`${x - 2} ${y - 2} ${width + 4} ${height + 4}`} size="hero" live>
      <App place={place} screen={LARGE} says />
      <AnimatePresence>
        <Comes key={place} place={place} isFirst={first.current} />
      </AnimatePresence>
      <rect
        className="lx-pic-frame"
        x={x}
        y={y}
        width={width}
        height={height}
        rx={10}
        pathLength={1}
      />
    </Picture>
  )
}

/** Small, to choose it by: what holds it is its frame. The one that is chosen is open, and the others as they are at rest. */
export function ShelfTile({
  place,
  isChosen,
}: {
  readonly place: ShelfPlace
  readonly isChosen: boolean
}) {
  const open = useGrown(isChosen)
  const laid = laidIn(place, SMALL)
  const size = 7 * SMALL.share
  return (
    <Picture box={`0 0 ${SMALL.width} ${SMALL.height}`} size="tile">
      <App place={place} screen={SMALL} says={false} />
      <Shelf
        laid={laid}
        open={open}
        size={size}
        look="lx-pic-full"
        lens={4 * SMALL.share}
        folds={false}
      />
    </Picture>
  )
}
