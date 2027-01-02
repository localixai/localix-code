/**
 * What the shelf has on it and beside it (`shelf.tsx`), by the stage it is at: its marks in their order, and the one card that stands beside it: what has come of a
 * session and looks out by itself, and what a call is asked or says as nobody is at the shelf. Who comes to a mark has its chat there, and no card.
 */
import type { ReactNode } from 'react'

import type { Edge } from '../lib/screen-edge.ts'
import { Told } from './shelf-card.tsx'
import type { OnCall, ShelfItem, Stage } from './shelf-item.ts'
import { CallSays } from './shelf-live.tsx'
import type { Mark } from './shelf-mark.tsx'
import { ACTS, CALL, callMarks, newMark, sessionMark } from './shelf-mark.tsx'
import type { PaneCard } from './shelf-pane.tsx'
import { cardOf, wordsOf } from './shelf-room.ts'

/** What of the shelf it is read from. */
interface Of {
  readonly edge: Edge
  readonly pick: (id: string) => void
  readonly begin: () => void
  readonly call?: OnCall | null
  readonly chat?: { readonly of: string | null; readonly draws: ReactNode } | null
}

export interface Now {
  readonly stage: Stage
  readonly pointed: string | null
  readonly isPeeking: boolean
}

interface Beside {
  readonly card: PaneCard | null
  /** The mark it is of; -1, the bar itself. */
  readonly at: number
  /** The mark that is shown as pointed at. */
  readonly marked: number | null
}

export const isAct = (id: string): boolean => ACTS.some((act) => act === id)

/** The marks there are, in their order: a call's own first, then the sessions but for the one it is with, and the way to a new one. */
export function marksOf(
  { pick, begin, call = null }: Of,
  shown: readonly ShelfItem[],
): readonly Mark[] {
  const sessions = shown.map((item) => sessionMark(item, pick))
  const way = newMark(begin, shown.length === 0)
  if (call === null) return [...sessions, way]
  const { of } = call
  return [...callMarks(call, () => (of === null ? undefined : pick(of))), ...sessions, way]
}

const sizeFor = (edge: Edge, item: ShelfItem) => cardOf(edge, item.answers === undefined ? 0 : 1)

/** What looks out by itself, of the session it has come of. */
function newsCard(item: ShelfItem, { edge, pick }: Of): PaneCard {
  const { id } = item
  return { id, ...sizeFor(edge, item), draws: <Told item={item} press={() => pick(id)} /> }
}

/** What a call shows by the bar itself as nobody is at it: what its agent asks, which the voice may answer, before what is said. */
function callCard({ edge, pick }: Of, call: OnCall, words: string): PaneCard | null {
  const { asks: item } = call
  if (item !== undefined) {
    const hint = item.answers === undefined ? {} : { hint: 'Say yes or no' }
    const draws = <Told item={item} press={() => pick(item.id)} {...hint} />
    return { id: ':asks', ...sizeFor(edge, item), draws }
  }
  if (words === '') return null
  return { id: ':words', ...wordsOf(edge), draws: <CallSays call={call} says={words} /> }
}

/** The mark an open chat is of: one that is on no mark comes out of the way to a new one, which is the last. */
function chatAt(of: string | null, call: OnCall | null, marks: readonly Mark[]): number {
  const id = call !== null && call.of === of ? CALL : of
  const place = marks.findIndex((mark) => mark.id === id)
  return place < 0 ? marks.length - 1 : place
}

/** What stands beside it. */
export function besideOf(
  props: Of,
  shown: readonly ShelfItem[],
  marks: readonly Mark[],
  now: Now & { readonly words: string },
): Beside {
  const { chat = null, call = null } = props
  const { stage, pointed, isPeeking, words } = now
  if (chat !== null) {
    const at = chatAt(chat.of, call, marks)
    return { card: null, at, marked: at }
  }
  const at = Math.max(
    0,
    marks.findIndex((mark) => mark.id === pointed),
  )
  if (stage === 'card') {
    // Who comes to a mark has its chat; only what looks out by itself is a card.
    const item = isPeeking ? shown.find(({ id }) => id === pointed) : undefined
    return { card: item === undefined ? null : newsCard(item, props), at, marked: at }
  }
  const card = stage === 'rest' && call !== null ? callCard(props, call, words) : null
  return { card, at: card === null ? at : -1, marked: null }
}
