/**
 * What the last answer of the window's session comes to: a text to put into the app, by what was
 * asked for (`Gives`), or none, and then the chat itself is shown. What a person asks in words of
 * their own is answered as a chat is, and a text meant for the app stands in it between fences
 * (`PUT_FENCE`). An answer that is that text and nothing else is shown as one, so a wish about the last text
 * gives the next one; with words around it, or with several, all of it is read, and each text has
 * its own way in (`spot-shown.ts`). Pure.
 */
import type { SessionView, Item } from '@localix-code/contracts'

import { BUSY } from '../lib/session-facts.ts'
import type { Gives } from './deed.ts'
import type { Idea } from './idea.ts'
import { ideaIn } from './idea.ts'
import { mended } from './mend.ts'
import type { Piece } from './pieces.ts'

/** How a text for the app is marked in an answer of many words. */
export const PUT_FENCE = 'insert'

export type Result =
  | { readonly kind: 'mended'; readonly pieces: readonly Piece[] }
  | { readonly kind: 'text'; readonly text: string }

export interface Turned {
  /** Null: it is no text for the app alone. */
  readonly result: Result | null
  /** The one text for the app that stands among its words; null, there is none, or there are several. */
  readonly inside: string | null
  readonly idea: Idea | null
  readonly busy: boolean
  /** Its words as they are read, for Copy. */
  readonly said: string
}

/** The items after the person's last message. */
function lastTurn(items: readonly Item[]): readonly Item[] {
  return items.slice(items.findLastIndex((item) => 'echo' in item) + 1)
}

/** Said to the person: a thought is timed, and is not. */
const said = (item: Item): readonly string[] =>
  'markdown' in item && !('startedAt' in item) && item.subagent === null ? [item.markdown] : []

/** The agent's words of these items: an answer broken by a tool's run is its last part. */
const wordsOf = (items: readonly Item[]): string =>
  items
    .slice(items.findLastIndex((item) => 'tool' in item) + 1)
    .flatMap(said)
    .join('')

const FENCES = new RegExp(`\`\`\`${PUT_FENCE}\\n([\\s\\S]*?)(?:\\n\`\`\`|$)`, 'g')

/** The texts for the app in an answer, and whether it says anything besides. */
function fencesIn(answer: string): { readonly texts: readonly string[]; readonly alone: boolean } {
  const texts = [...answer.matchAll(FENCES)].map(([, put = '']) => put)
  return { texts, alone: texts.length === 1 && answer.replaceAll(FENCES, '').trim() === '' }
}

/** The one text an answer brings, whatever is said around it; null, none or several. */
const fenced = (answer: string): string | null => {
  const { texts } = fencesIn(answer)
  return texts.length === 1 ? (texts[0] ?? null) : null
}

/** Whether the last answer has a text the person may put in, wherever they go for it. */
export const bringsText = (items: readonly Item[]): boolean =>
  fencesIn(wordsOf(lastTurn(items))).texts.length > 0

type Read = (answer: string, typed: string, whole: boolean) => Result | null

const text = (put: string): Result | null => (put === '' ? null : { kind: 'text', text: put })

const READ: { readonly [G in Gives]: Read | null } = {
  says: null,
  does: null,
  finds: null,
  keeps: null,
  mends: (answer, typed, whole) => {
    const right = mended(typed, answer, whole)
    return right === null ? text(answer.trim()) : { kind: 'mended', pieces: right.pieces }
  },
  instead: (answer) => text((fenced(answer) ?? answer).trim()),
  after: (answer) => text(fenced(answer) ?? answer),
}

/** Whether what was asked for is a text for the app, and no chat to read. */
export const givesText = (gives: Gives): boolean => READ[gives] !== null

/** `gives`: what was asked for; null, the person's own words. `typed`: the text it was asked of. */
export function turnedOf(
  { items, turn }: Pick<SessionView, 'items' | 'turn'>,
  gives: Gives | null,
  typed: string,
): Turned {
  const last = lastTurn(items)
  const busy = BUSY[turn.state]
  const { text: answer, idea } = ideaIn(wordsOf(last), !busy)
  const { texts, alone } = fencesIn(answer)
  const [only = null] = texts
  const inside = gives === null && !alone && texts.length === 1 ? only : null
  const turned = { idea, busy, said: answer.trim(), inside }
  if (gives === null) return { ...turned, result: alone && only !== null ? text(only) : null }
  const read = READ[gives]
  return {
    ...turned,
    result: read === null || answer === '' ? null : read(answer, typed, !busy),
  }
}

/** Whether an agent has begun on what it was asked when the talk held that many items. One that is
 *  quick is done by the time the page hears of it: its answer says so. */
export function hasBegun(session: SessionView | undefined, held: number): boolean {
  if (session === undefined) return false
  const last = session.items.at(-1)
  const isAnswered = session.items.length > held && last !== undefined && !('echo' in last)
  return BUSY[session.turn.state] || isAnswered
}
