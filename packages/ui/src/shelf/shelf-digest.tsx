/**
 * What the shelf says at rest, at a glance and with nobody at it: one sign and one word. The sign says what matters most, a dot for what waits for the person
 * and a turning arc round it while anything works; the word, how many wait, or how long the one at work has been at it. With nothing of that it says
 * nothing. At a notch the sign is on one side of it and the word on the other.
 */
import type { MotionValue } from 'motion/react'
import { motion, useTransform } from 'motion/react'
import type { ReactNode } from 'react'

import { shortSpan } from '../lib/time.ts'
import type { Edge } from '../lib/screen-edge.ts'
import { useClock } from '../motion/use-clock.ts'
import type { ShelfItem, Standing } from './shelf-item.ts'
import type { Room } from './shelf-room.ts'
import { digestAt } from './shelf-room.ts'
import { placed } from './shelf-shape.ts'

const MINUTE = 60_000

/** What matters most of all there is: it says that, and how many there are of it. */
export interface Digest {
  readonly is: Exclude<Standing, 'rests'>
  readonly count: number
  /** Something works, whatever else there is. */
  readonly works: boolean
  /** Since when the only one at work has been at it. */
  readonly since: number | null
}

/** Who waits for the person comes before what they may read, and that before what only goes on. */
const FIRST = ['asks', 'said', 'works'] as const

/** Null, there is nothing to say. */
export function digestOf(items: readonly ShelfItem[]): Digest | null {
  const of = (is: Standing) => items.filter((item) => item.is === is)
  const is = FIRST.find((each) => of(each).length > 0)
  if (is === undefined) return null
  const all = of(is)
  const since = is === 'works' && all.length === 1 ? (all[0]?.since ?? null) : null
  return { is, count: all.length, works: of('works').length > 0, since }
}

const SAYS: { readonly [K in Digest['is']]: string } = {
  asks: 'waiting for you',
  said: 'done',
  works: 'at work',
}

const Sign = ({ is, works }: Pick<Digest, 'is' | 'works'>) => (
  <svg
    className="lx-shelf-sign"
    data-is={is}
    data-works={works ? '' : undefined}
    viewBox="0 0 12 12"
    aria-hidden="true"
  >
    {works ? (
      <>
        <circle className="lx-shelf-sign-way" cx="6" cy="6" r="5" />
        <circle className="lx-shelf-sign-arc" cx="6" cy="6" r="5" pathLength="100" />
      </>
    ) : null}
    {is === 'works' ? null : <circle className="lx-shelf-sign-dot" cx="6" cy="6" r="2.5" />}
  </svg>
)

function Word({ count, since }: Pick<Digest, 'count' | 'since'>) {
  const now = useClock(since !== null, MINUTE)
  return <span className="lx-shelf-word">{since === null ? count : shortSpan(now - since)}</span>
}

export function ShelfDigest(props: {
  readonly digest: Digest
  readonly open: MotionValue<number>
  readonly edge: Edge
  readonly middle: number
  readonly room: Room
}) {
  const { digest, open, edge, middle, room } = props
  // It is gone before the marks are there.
  const opacity = useTransform(open, (value) => Math.max(0, 1 - Math.max(0, value) * 3.5))
  const [sign, word] = [<Sign key="sign" {...digest} />, <Word key="word" {...digest} />]
  const places = digestAt(edge, middle, room.notch ?? null)
  const said: readonly ReactNode[] = places.length === 1 ? [[sign, word]] : [sign, word]
  return (
    <motion.span
      className="lx-shelf-digest"
      style={{ opacity }}
      role="status"
      aria-label={`${digest.count} ${SAYS[digest.is]}`}
    >
      {places.map(({ across, along }, index) => {
        const { x, y } = placed[edge](across, along, room.deep)
        return (
          <span key={index} style={{ left: x, top: y }}>
            {said[index]}
          </span>
        )
      })}
    </motion.span>
  )
}
