/**
 * The four places drawn in one line, in one hand: the app's window (files, a terminal, the
 * chat), the editor (its bar of views, code, the chat), the browser (a page and the side panel's
 * chat) and the phone (the chat alone); and the shelf over whatever app is on the screen. In each place, three rows, one per agent, appear in turn and
 * then write by turns, as agents at work, when the picture is `live`; small ones stand still.
 * Line and theme colour only, and with Reduce Motion every one stands still in its last frame.
 * Decorative: the words beside it say it.
 *
 * One geometry: each picture's box is its frame and the half of its stroke, nothing around, so
 * every picture of a size is as tall as every other, the phone narrow and the windows wide, and
 * each starts at its box's left edge. The size is the picture's own (`hero` on a first screen,
 * `thumb` on a card), never a width a place sets.
 */
import type { ReactNode } from 'react'

import type { Product } from './products.ts'

/** A thin line, faint, or a thick one standing for text. */
function Line(props: {
  readonly x1: number
  readonly x2: number
  readonly y: number
  readonly look: 'faint' | 'text' | 'code'
}) {
  const { x1, x2, y, look } = props
  return <line className={`lx-pic-${look}`} x1={x1} x2={x2} y1={y} y2={y} />
}

/** The window's frame with its bar and three dots; `pathLength` lets it draw itself in. */
function Window({ children }: { readonly children: ReactNode }) {
  return (
    <>
      <rect className="lx-pic-frame" x={8} y={6} width={184} height={108} rx={10} pathLength={1} />
      <Line x1={8} x2={192} y={22} look="faint" />
      {[18, 25, 32].map((x) => (
        <circle key={x} className="lx-pic-dot" cx={x} cy={14} r={2} />
      ))}
      {children}
    </>
  )
}

/** The chat: three agents' rows from `top`, and the composer under them, between `x` and 180. */
function Chat({ x, top, gap }: { readonly x: number; readonly top: number; readonly gap: number }) {
  return (
    <>
      {[0, 1, 2].map((index) => {
        const y = top + index * gap
        return (
          <g key={y} className="lx-pic-row" style={{ ['--row' as string]: index }}>
            <rect className="lx-pic-mark" x={x} y={y} width={9} height={9} rx={3} />
            <line className="lx-pic-write" x1={x + 15} x2={180} y1={y + 4.5} y2={y + 4.5} />
          </g>
        )
      })}
      <rect className="lx-pic-composer" x={x} y={94} width={180 - x} height={11} rx={4} />
    </>
  )
}

const DESKTOP = (
  <Window>
    <line className="lx-pic-faint" x1={50} x2={50} y1={22} y2={114} />
    {[34, 44, 54, 64].map((y, index) => (
      <Line key={y} x1={index === 0 ? 18 : 24} x2={42} y={y} look="text" />
    ))}
    {[36, 48, 60].map((y, index) => (
      <g key={y}>
        <path className="lx-pic-prompt" d={`M58 ${y - 3} l3 3 l-3 3`} />
        <Line x1={66} x2={[110, 96, 104][index] ?? 100} y={y} look="text" />
      </g>
    ))}
    <line className="lx-pic-faint" x1={124} x2={124} y1={22} y2={114} />
    <Chat x={132} top={34} gap={18} />
  </Window>
)

const VSCODE = (
  <Window>
    {[32, 44, 56].map((y) => (
      <rect key={y} className="lx-pic-tool" x={13} y={y} width={8} height={8} rx={2} />
    ))}
    <line className="lx-pic-faint" x1={26} x2={26} y1={22} y2={114} />
    {[34, 44, 54].map((y, index) => (
      <Line key={y} x1={index === 0 ? 32 : 37} x2={54} y={y} look="text" />
    ))}
    <line className="lx-pic-faint" x1={60} x2={60} y1={22} y2={114} />
    {[
      [68, 104],
      [74, 112],
      [80, 108],
      [74, 96],
      [68, 84],
    ].map(([from = 68, to = 100], index) => (
      <Line key={index} x1={from} x2={to} y={34 + index * 10} look="code" />
    ))}
    <line className="lx-pic-faint" x1={124} x2={124} y1={22} y2={114} />
    <Chat x={132} top={34} gap={18} />
  </Window>
)

const CHROME = (
  <Window>
    <rect className="lx-pic-tab" x={42} y={9} width={44} height={10} rx={3} />
    {[40, 50, 60, 70].map((y, index) => (
      <Line key={y} x1={20} x2={index === 3 ? 80 : 108} y={y} look="text" />
    ))}
    <rect className="lx-pic-field" x={20} y={82} width={88} height={12} rx={3} />
    <line className="lx-pic-faint" x1={124} x2={124} y1={22} y2={114} />
    <Chat x={132} top={34} gap={18} />
  </Window>
)

const MOBILE = (
  <>
    <rect className="lx-pic-frame" x={72} y={6} width={56} height={108} rx={12} pathLength={1} />
    <line className="lx-pic-faint" x1={94} x2={106} y1={12} y2={12} />
    {[0, 1, 2].map((index) => {
      const y = 28 + index * 20
      return (
        <g key={y} className="lx-pic-row" style={{ ['--row' as string]: index }}>
          <rect className="lx-pic-mark" x={80} y={y} width={9} height={9} rx={3} />
          <line className="lx-pic-write" x1={95} x2={120} y1={y + 4.5} y2={y + 4.5} />
        </g>
      )
    })}
    <rect className="lx-pic-composer" x={80} y={96} width={40} height={11} rx={4} />
  </>
)

/** A screen with somebody's app on it, and at its edge the shelf of the chats, one of which says something. */
const SHELF = (
  <>
    <rect className="lx-pic-frame" x={8} y={6} width={184} height={108} rx={10} pathLength={1} />
    <Line x1={8} x2={192} y={18} look="faint" />
    {[36, 48, 60, 72, 84].map((y, index) => (
      <Line key={y} x1={24} x2={[92, 76, 84, 88, 60][index] ?? 80} y={y} look="code" />
    ))}
    <g className="lx-pic-row" style={{ ['--row' as string]: 1 }}>
      <path
        className="lx-pic-mark"
        d="M192 26c0 6-4 8-9 8h-3c-4 0-6 3-6 6v40c0 3 2 6 6 6h3c5 0 9 2 9 8z"
      />
      {[47, 60, 73].map((y) => (
        <circle key={y} className="lx-pic-on" cx={183} cy={y} r={3.5} />
      ))}
    </g>
    <g className="lx-pic-row" style={{ ['--row' as string]: 3 }}>
      <path
        className="lx-pic-mark"
        d="M170 47l-5-4v-3a5 5 0 0 0-5-5h-44a5 5 0 0 0-5 5v20a5 5 0 0 0 5 5h44a5 5 0 0 0 5-5v-9z"
      />
      <line className="lx-pic-said" x1={119} x2={141} y1={44} y2={44} />
      <line className="lx-pic-said" x1={119} x2={155} y1={54} y2={54} />
    </g>
  </>
)

/** What is drawn: one of the places, or the shelf over them all. */
type Drawn = Product | 'shelf'

const PICTURES: { readonly [P in Drawn]: ReactNode } = {
  shelf: SHELF,
  desktop: DESKTOP,
  vscode: VSCODE,
  chrome: CHROME,
  mobile: MOBILE,
}

/** Each picture's box: its frame (windows 8,6 184×108; the phone 72,6 56×108) and 2 around. */
const WINDOW_BOX = '6 4 188 112'
const BOXES: { readonly [P in Drawn]: string } = {
  shelf: WINDOW_BOX,
  desktop: WINDOW_BOX,
  vscode: WINDOW_BOX,
  chrome: WINDOW_BOX,
  mobile: '70 4 60 112',
}

/** How large a picture is drawn: on a first screen, or on a card. */
export type PictureSize = 'hero' | 'thumb'

export function ProductPicture({
  product,
  size,
  live = false,
}: {
  readonly product: Drawn
  readonly size: PictureSize
  readonly live?: boolean
}) {
  const classes = `lx-pic lx-pic-${size}${live ? ' lx-pic-live' : ''}`
  return (
    <svg className={classes} viewBox={BOXES[product]} aria-hidden="true" focusable="false">
      {PICTURES[product]}
    </svg>
  )
}
