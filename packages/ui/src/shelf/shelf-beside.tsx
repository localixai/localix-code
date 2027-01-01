/**
 * What the shelf has on it and beside it (`shelf.tsx`), by the stage it is at: its marks in their order, and the one card that stands beside it. That is
 * a session's or the call's as its mark is pointed at, what a call is asked or says as nobody is at the shelf, and none with an open chat.
 */
import type { ReactNode } from 'react'

import type { Edge } from '../lib/screen-edge.ts'
import { Told, ToldWhole } from './shelf-card.tsx'
import type { OnCall, ShelfItem, Stage } from './shelf-item.ts'
import { CallSays, CallTold } from './shelf-live.tsx'
import type { Mark } from './shelf-mark.tsx'
import { ACTS, CALL, callMarks, openMark, sessionMark } from './shelf-mark.tsx'
import type { PaneCard } from './shelf-pane.tsx'
import { cardOf, wordsOf } from './shelf-room.ts'

/** What of the shelf it is read from. */
interface Of {
  readonly edge: Edge
  readonly pick: (id: string) => void
  readonly open: () => void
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

/** The marks there are, in their order: a call's own first, then the sessions but for the one it is with, and the way to the chat. */
export function marksOf(
  { pick, open, call = null }: Of,
  shown: readonly ShelfItem[],
): readonly Mark[] {
  const sessions = shown.map((item) => sessionMark(item, pick))
  const way = openMark(open, shown.length === 0)
  if (call === null) return [...sessions, way]
  const { of } = call
  return [...callMarks(call, () => (of === null ? open() : pick(of))), ...sessions, way]
}

const sizeFor = (edge: Edge, item: ShelfItem) => cardOf(edge, item.answers === undefined ? 0 : 1)

/** A session's card. By itself it only says what is asked; all of it unfolds to who comes to it. */
function sessionCard(item: ShelfItem, { edge, pick }: Of, isPeeking: boolean): PaneCard {
  const { id } = item
  const size = sizeFor(edge, item)
  const goes = () => pick(id)
  return item.asks !== undefined && !isPeeking
    ? { id, ...size, isNatural: true, draws: <ToldWhole item={item} press={goes} /> }
    : { id, ...size, draws: <Told item={item} press={goes} /> }
}

/** The card of that mark: a session's, or the call's; null, it has none. */
function cardAt(
  { id, press }: Mark,
  props: Of,
  shown: readonly ShelfItem[],
  isPeeking: boolean,
): PaneCard | null {
  const { edge, call = null } = props
  const onCall = id === CALL ? call : null
  const asked = onCall?.item?.is === 'asks' ? onCall.item : undefined
  const item = asked ?? shown.find((each) => each.id === id)
  if (item !== undefined) return sessionCard(item, props, isPeeking)
  if (onCall === null) return null
  return { id, ...cardOf(edge, 0), draws: <CallTold call={onCall} press={press} /> }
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

/** The mark an open chat is of: one that is on no mark comes out of the way to it, which is the last. */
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
    const mark = marks[at] ?? openMark(props.open, false)
    return { card: cardAt(mark, props, shown, isPeeking), at, marked: at }
  }
  const card = stage === 'rest' && call !== null ? callCard(props, call, words) : null
  return { card, at: card === null ? at : -1, marked: null }
}
