/**
 * The chat made small, folded to the edge of the screen (docs/ui.md "Over other apps"): a strip with a speck for each session, and, as the
 * pointer comes to it, their marks and then their names and last words. It is one body that grows inward from its edge; the marks
 * never move, so the hand that goes for one finds it there. The window it stands in is as large as it gets and the shell cuts it out of that, so nothing waits for a resize.
 */
import { motion, useReducedMotion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'

import { SessionMark } from '../controls/session-mark.tsx'
import { Icon } from '../icons/icon.tsx'
import { MOTION } from '../motion/transitions.ts'
import type { Edge, ShelfItem, Stage } from './shelf-item.ts'
import { onShelf, WORDS } from './shelf-item.ts'
import { ShelfStage } from './shelf-stage.ts'

/** How deep it is at each stage, inward from its edge. */
const DEPTH = { rest: 10, marks: 44, lines: 300 } as const
/** At the head or the foot of the screen the names stand under the marks, one at a time. */
const DEPTH_ACROSS = { rest: 10, marks: 44, lines: 92 } as const

/** The words are laid out once, at the width they will have. */
const WIDE = { '--lx-shelf-wide': `${DEPTH.lines}px` } as Readonly<Record<string, string>>

const isUpright = (edge: Edge): boolean => edge === 'left' || edge === 'right'

const MARK = 16
/** The last of them is no session, but the way to the chat. */
const OPEN = ':open'

function Mark({ item: { is, led } }: { readonly item: ShelfItem }) {
  return (
    <span className="lx-shelf-mark" data-is={is} aria-hidden="true">
      <SessionMark {...led} size={MARK} />
    </span>
  )
}

const Words = ({ item: { name, says, is } }: { readonly item: ShelfItem }) => (
  <span className="lx-shelf-words">
    <span className="lx-shelf-name">{name}</span>
    <span className="lx-shelf-says">{says === '' ? WORDS[is] : says}</span>
  </span>
)

const OpenWords = () => (
  <span className="lx-shelf-words">
    <span className="lx-shelf-name">Open Chat</span>
  </span>
)

/** At rest: how each of them stands, by a speck where its mark will be. */
const Specks = ({ items }: { readonly items: readonly ShelfItem[] }) => (
  <span className="lx-shelf-specks" aria-hidden="true">
    {items.map(({ id, is }) => (
      <span key={id} className="lx-shelf-speck" data-is={is} />
    ))}
  </span>
)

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

/** The stage as it is now, and what the pointer and the keys do to it. */
function useStage(held: Stage | undefined) {
  const [stage, setStage] = useState<Stage>('rest')
  const [by] = useState(() => new ShelfStage(setStage))
  useEffect(() => by.ends, [by])
  return { stage: held ?? stage, by }
}

export function Shelf({ items, edge, pick, open, held }: ShelfProps) {
  const still = useReducedMotion() ?? false
  const { stage, by } = useStage(held)
  const [pointed, setPointed] = useState<string | null>(null)
  const box = useRef<HTMLElement>(null)
  const shown = onShelf(items)
  const isSide = isUpright(edge)
  const depth = (isSide ? DEPTH : DEPTH_ACROSS)[stage]
  const told = pointed === OPEN ? undefined : (shown.find(({ id }) => id === pointed) ?? shown[0])
  const points = (id: string) => {
    setPointed(id)
    by.stays()
  }
  const goes = (act: () => void) => () => {
    by.folds()
    act()
  }
  return (
    <motion.nav
      ref={box}
      className="lx-shelf"
      data-edge={edge}
      data-stage={stage}
      aria-label="Sessions"
      initial={false}
      animate={isSide ? { width: depth } : { height: depth }}
      transition={still ? { duration: 0 } : MOTION.unfold}
      style={WIDE}
      onPointerEnter={by.comes}
      onPointerLeave={by.leaves}
      // At rest it is too narrow to press one of them: a press opens it.
      onClick={() => (stage === 'rest' ? by.opens() : undefined)}
      onFocus={(event) => (event.target.matches(':focus-visible') ? by.opens() : undefined)}
      onBlur={(event) =>
        box.current?.contains(event.relatedTarget) === true ? undefined : by.leaves()
      }
      onKeyDown={(event) => (event.key === 'Escape' ? by.folds() : undefined)}
    >
      <Specks items={shown} />
      <ul className="lx-shelf-all">
        {shown.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className="lx-shelf-item"
              data-pointed={(stage === 'lines' && item.id === told?.id) || undefined}
              aria-label={`${item.name}: ${WORDS[item.is]}`}
              onPointerEnter={() => points(item.id)}
              onFocus={() => setPointed(item.id)}
              onClick={goes(() => pick(item.id))}
            >
              {isSide ? <Words item={item} /> : null}
              <Mark item={item} />
            </button>
          </li>
        ))}
        <li className="lx-shelf-open">
          <button
            type="button"
            className="lx-shelf-item"
            aria-label="Open Chat"
            data-pointed={(stage === 'lines' && pointed === OPEN) || undefined}
            onPointerEnter={() => points(OPEN)}
            onFocus={() => setPointed(OPEN)}
            onClick={goes(open)}
          >
            {isSide ? <OpenWords /> : null}
            <span className="lx-shelf-mark" aria-hidden="true">
              <Icon name="chat" size={MARK} />
            </span>
          </button>
        </li>
      </ul>
      {isSide ? null : (
        <span className="lx-shelf-under" aria-hidden="true">
          {told === undefined ? <OpenWords /> : <Words item={told} />}
        </span>
      )}
    </motion.nav>
  )
}
