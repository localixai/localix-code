/** A mark on the shelf (`shelf.tsx`): a session by what leads it, in a ring that says how it stands, or the way to the chat; at rest, a speck. */
import type { MotionValue } from 'motion/react'
import { motion, useTransform } from 'motion/react'

import { SessionMark } from '../controls/session-mark.tsx'
import { Icon } from '../icons/icon.tsx'
import type { Edge } from '../lib/screen-edge.ts'
import type { OnCall, ShelfItem, Standing } from './shelf-item.ts'
import { CALLS, WORDS } from './shelf-item.ts'
import type { Full } from './shelf-room.ts'
import { markAt } from './shelf-room.ts'
import { placed } from './shelf-shape.ts'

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
  readonly full: Full
  readonly deep: number
}

/** Where a mark is at this moment, and how much of it is there. */
function usePlace({ open, edge, at, full, deep }: Stands) {
  const spot = (value: number) => {
    const { across, along } = markAt(value, at, full)
    return placed[edge](across, along, deep)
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

/** The way to the chat; on a call, the call: a voice's bars, moving while somebody is heard. */
const Way = ({ call }: { readonly call: OnCall | null }) =>
  call === null ? (
    <Icon name="chat" size={17} />
  ) : (
    <span className="lx-shelf-call" data-call={call}>
      <i />
      <i />
      <i />
      <i />
    </span>
  )

interface OneProps extends Stands {
  readonly call: OnCall | null
  readonly item: ShelfItem | null
  readonly isPointed: boolean
  readonly points: () => void
  readonly press: () => void
}

/** A session on the shelf; null, the way to the chat. */
export function One({ item, call, isPointed, points, press, ...stands }: OneProps) {
  const { at } = stands
  const { x, y, speck, mark, scale } = usePlace(stands)
  const way = call === null ? 'Open Chat' : `Open Chat: ${CALLS[call]}`
  const name = item === null ? way : `${item.name}: ${WORDS[item.is]}`
  return (
    <motion.button
      type="button"
      className="lx-shelf-one"
      data-pointed={isPointed || undefined}
      style={{ x, y }}
      aria-label={name}
      onPointerEnter={points}
      onFocus={() => (document.hasFocus() ? points() : undefined)}
      onClick={press}
    >
      {at >= stands.full.specks ? null : (
        <motion.span
          className="lx-shelf-speck"
          data-is={item?.is ?? (call === null ? 'rests' : 'call')}
          style={{ opacity: speck }}
        />
      )}
      <motion.span className="lx-shelf-mark" style={{ opacity: mark, scale }}>
        {item === null ? (
          <Way call={call} />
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
