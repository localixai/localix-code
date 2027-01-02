/** A mark on the shelf (`shelf.tsx`): a session by what leads it, in a ring that says how it stands; a call's voice, hold and end; the way to a new one. At rest, a speck. */
import type { MotionValue } from 'motion/react'
import { motion, useTransform } from 'motion/react'
import type { ReactNode } from 'react'

import { SessionMark } from '../controls/session-mark.tsx'
import { Icon } from '../icons/icon.tsx'
import type { Edge } from '../lib/screen-edge.ts'
import type { OnCall, ShelfItem, Standing } from './shelf-item.ts'
import { CALL_WORDS, WORDS } from './shelf-item.ts'
import { CallWave } from './shelf-live.tsx'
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

/** One of them: what it is called, looks like, and does as it is pressed. */
export interface Mark {
  readonly id: string
  readonly name: string
  readonly draws: ReactNode
  /** How it is told at rest; null, not at all. */
  readonly speck: Standing | null
  readonly press: () => void
}

/** What a press on it does is done at once, with the shelf as it is; the others lead to a chat. */
export const ACTS = [':hold', ':end'] as const
/** A call's voice, and the way to a new session, which is none yet. */
export const CALL = ':call'
export const NEW = ':new'

export const sessionMark = (item: ShelfItem, pick: (id: string) => void): Mark => ({
  id: item.id,
  name: `${item.name}: ${WORDS[item.is]}`,
  draws: (
    <>
      <Ring is={item.is} />
      <SessionMark {...item.led} size={14} />
    </>
  ),
  speck: item.is,
  press: () => pick(item.id),
})

export const newMark = (begin: () => void, isAlone: boolean): Mark => ({
  id: NEW,
  name: 'New Session',
  draws: <Icon name="plus" size={15} />,
  // With no session the sliver still says where the shelf is.
  speck: isAlone ? 'rests' : null,
  press: begin,
})

/** The call's own. */
export function callMarks(call: OnCall, open: () => void): readonly Mark[] {
  const isHeld = call.phase === 'held'
  return [
    {
      id: CALL,
      name: `${call.name}: ${CALL_WORDS[call.phase]}`,
      draws: <CallWave phase={isHeld ? 'ready' : call.phase} />,
      speck: null,
      press: open,
    },
    {
      id: ACTS[0],
      name: isHeld ? 'Go On' : 'Hold the Call',
      draws: (
        <span className="lx-shelf-act">
          <Icon name={isHeld ? 'mic' : 'pause'} size={14} />
        </span>
      ),
      speck: null,
      press: call.hold,
    },
    {
      id: ACTS[1],
      name: 'Hang Up',
      draws: (
        <span className="lx-shelf-act" data-ends="">
          <Icon name="call" size={14} />
        </span>
      ),
      speck: null,
      press: call.end,
    },
  ]
}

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

interface OneProps extends Stands {
  readonly mark: Mark
  readonly isPointed: boolean
  readonly points: () => void
  readonly press: () => void
  /** What is brought over it is for it, as its chat stands beside the shelf; null, nothing is yet. */
  readonly takes: ((brought: DataTransfer) => void) | null
}

export function One({ mark, isPointed, points, press, takes, ...stands }: OneProps) {
  const { x, y, speck, mark: seen, scale } = usePlace(stands)
  return (
    <motion.button
      type="button"
      className="lx-shelf-one"
      data-pointed={isPointed || undefined}
      style={{ x, y }}
      aria-label={mark.name}
      onPointerEnter={points}
      // While something is dragged nothing is told of the pointer.
      onDragEnter={points}
      onDragOver={(event) => (takes === null ? undefined : event.preventDefault())}
      onDrop={(event) => {
        event.preventDefault()
        takes?.(event.dataTransfer)
      }}
      onFocus={() => (document.hasFocus() ? points() : undefined)}
      onClick={press}
    >
      {mark.speck === null || stands.at >= stands.full.specks ? null : (
        <motion.span className="lx-shelf-speck" data-is={mark.speck} style={{ opacity: speck }} />
      )}
      <motion.span className="lx-shelf-mark" style={{ opacity: seen, scale }}>
        {mark.draws}
      </motion.span>
    </motion.button>
  )
}
