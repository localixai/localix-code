/**
 * A screen in small with somebody's app on it and the shelf at one of its places, drawn by the shelf's own measures (`shelf-room.ts`), so the picture is what
 * is seen there: small to choose a place by, and large in the first steps, where a chat says something beside it. Decorative: the words beside it say it.
 */
import type { Edge, ShelfPlace } from '../lib/screen-edge.ts'
import { edgeOf } from '../lib/screen-edge.ts'
import type { PictureSize } from '../welcome/pictures.tsx'
import { Picture } from '../welcome/pictures.tsx'
import { bodyAt, FROM, markAt } from './shelf-room.ts'
import { bodyPath, cardPath, LAID, placed } from './shelf-shape.ts'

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
  // The notch is a little deeper than the bar, and up to the very edge.
  const notch = place === 'notch' ? { deep: (bar + 1) / share, long: 74 } : null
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

/** The shelf, open with its marks, and, where it `says` something, a chat beside it. */
function Shelf({
  place,
  screen,
  says,
}: {
  readonly place: ShelfPlace
  readonly screen: Screen
  readonly says: boolean
}) {
  const { share } = screen
  const { edge, notch, from, deep, middle } = roomIn(place, screen)
  const full = { count: COUNT, middle, notch }
  const inset = notch?.deep ?? 0
  const pane = isFlat(edge) ? { deep: 104, long: 210 } : { deep: 184, long: 96 }
  const card = { points: middle, middle, from: FROM.open + inset, ...pane }
  const at = (across: number, along: number) => {
    const { x, y } = placed[edge](across, along, deep)
    return { x: from.x + x * share, y: from.y + y * share }
  }
  const words = at(card.from + 13 + (pane.deep - 13) / 2, middle)
  const { x: cx, y: cy } = at(inset / 2, middle)
  const lens = { cx, cy }
  const lay = `translate(${from.x} ${from.y}) scale(${share}) ${LAID[edge](deep)}`
  return (
    <>
      <g className="lx-pic-row" style={{ ['--row' as string]: 1 }}>
        <path className="lx-pic-mark" d={bodyPath(bodyAt(1, full, { edge }))} transform={lay} />
        {notch === null ? null : <circle className="lx-pic-lens" {...lens} r={4 * share} />}
        {Array.from({ length: COUNT }, (_, index) => {
          const { across, along } = markAt(1, index, full)
          const { x, y } = at(across, along)
          return (
            <circle
              key={index}
              className={says ? 'lx-pic-on' : 'lx-pic-full'}
              cx={x}
              cy={y}
              r={(says ? 11 : 7) * share}
            />
          )
        })}
      </g>
      {says ? (
        <g className="lx-pic-row" style={{ ['--row' as string]: 3 }}>
          <path className="lx-pic-mark" d={cardPath(card)} transform={lay} />
          {[22, 36].map((long, index) => (
            <line
              key={long}
              className="lx-pic-said"
              x1={words.x - 20}
              x2={words.x - 20 + long}
              y1={words.y - 5 + index * 10}
              y2={words.y - 5 + index * 10}
            />
          ))}
        </g>
      ) : null}
    </>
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
  const from = x + width * (middle - LENGTHS[0] / 2)
  const lengths = says && isFlat(edge) ? LENGTHS.slice(0, 3) : LENGTHS
  return (
    <>
      <line className="lx-pic-faint" x1={x} x2={x + width} y1={y + bar} y2={y + bar} />
      {lengths.map((long, index) => {
        const at = y + height * (begins + index * 0.11)
        return (
          <line
            key={long}
            className="lx-pic-code"
            x1={from}
            x2={from + width * long}
            y1={at}
            y2={at}
          />
        )
      })}
    </>
  )
}

/** Large, in the first steps: the whole of it draws itself in as it is first seen, and as another place is chosen only the shelf comes there. */
export function ShelfScene({
  place,
  live,
}: {
  readonly place: ShelfPlace
  readonly live: boolean
}) {
  const { x, y, width, height } = LARGE
  return (
    <Picture box={`${x - 2} ${y - 2} ${width + 4} ${height + 4}`} size="hero" live={live}>
      <App place={place} screen={LARGE} says />
      <g key={place} className={live ? undefined : 'lx-pic-comes'}>
        <Shelf place={place} screen={LARGE} says />
      </g>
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

const TILE: PictureSize = 'tile'

/** Small, to choose it by: what holds it is its frame. */
export const ShelfTile = ({ place }: { readonly place: ShelfPlace }) => (
  <Picture box={`0 0 ${SMALL.width} ${SMALL.height}`} size={TILE}>
    <App place={place} screen={SMALL} says={false} />
    <Shelf place={place} screen={SMALL} says={false} />
  </Picture>
)
