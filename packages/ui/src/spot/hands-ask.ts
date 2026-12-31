/**
 * What the agent's hands ask of the person before a press in an app: one question at a time for
 * each chat, drawn in its window or in the stack while the person is
 * elsewhere (`hands-asked.tsx`), and answered by a press there. The hands are of the page of the window
 * over other apps; Localix Code's window has the same questions (`mirrorHandsAsks`), so the
 * person answers where they are.
 */
import { useSyncExternalStore } from 'react'

import { MEANT_AFTER } from '../lib/meant.ts'

export interface HandsAsk {
  /** What the agent says, its lines told apart by a line separator (U+2028); after the first line break, what is really done. */
  readonly words: string
  /** The words of the button that lets it. */
  readonly yes: string
  /** Yes; not heard while the question has only just come up (`MEANT_AFTER`). */
  readonly allow: () => void
  readonly refuse: () => void
}

type Asks = ReadonlyMap<string, HandsAsk>

let now: Asks = new Map()
const watchers = new Set<() => void>()

const put = (chat: string, ask: HandsAsk | null) => {
  const next = new Map(now)
  if (ask === null) next.delete(chat)
  else next.set(chat, ask)
  now = next
  for (const watcher of watchers) watcher()
}

/** How long a call of an agent's tool may wait for the person: localixd gives one up after two
 *  minutes, and the agent would hear of a failure where there is only a person who is away. */
const WAITS_MS = 90_000

/** The questions put, answered or not, until the agent has heard what was said. */
const asked = new Map<string, { readonly words: string; readonly said: Promise<boolean> }>()

function puts(chat: string, words: string, yes: string): Promise<boolean> {
  dropHandsAsk(chat)
  const since = Date.now()
  const said = new Promise<boolean>((resolve) => {
    const answer = (allowed: boolean) => {
      put(chat, null)
      resolve(allowed)
    }
    put(chat, {
      words,
      yes,
      allow: () => {
        if (Date.now() - since >= MEANT_AFTER) answer(true)
      },
      refuse: () => answer(false),
    })
  })
  asked.set(chat, { words, said })
  return said
}

/**
 * Asks in that chat; its question before, if it still stands, is answered no. Null: the person has
 * not answered within `waits`, and the question stands on: asked the same again, the agent waits
 * for that one, or hears at once what was said meanwhile.
 */
export async function askHands(
  chat: string,
  words: string,
  yes: string,
  waits = WAITS_MS,
): Promise<boolean | null> {
  const stands = asked.get(chat)
  const said = stands?.words === words ? stands.said : puts(chat, words, yes)
  let late: ReturnType<typeof setTimeout> | undefined
  const nobody = new Promise<null>((resolve) => {
    late = setTimeout(() => resolve(null), waits)
  })
  const heard = await Promise.race([said, nobody])
  clearTimeout(late)
  if (heard !== null && asked.get(chat)?.said === said) asked.delete(chat)
  return heard
}

/** The question is given up, and what was said to it is no answer to a later one: the turn that
 *  asked is over. */
export function dropHandsAsk(chat: string): void {
  now.get(chat)?.refuse()
  asked.delete(chat)
}

/** The question that stands in that chat. */
export const handsAskNow = (chat: string): HandsAsk | null => now.get(chat) ?? null

export const followHandsAsks = (watcher: () => void): (() => void) => {
  watchers.add(watcher)
  return () => void watchers.delete(watcher)
}

/** A question as another page is told of it. */
export interface HandsAskTold {
  readonly chat: string
  readonly words: string
  readonly yes: string
}

export const handsAsksNow = (): readonly HandsAskTold[] =>
  [...now].map(([chat, { words, yes }]) => ({ chat, words, yes }))

/** The person's word, given in another page. */
export function answerHandsAsk({ chat, words }: Pick<HandsAskTold, 'chat' | 'words'>, is: boolean) {
  const ask = now.get(chat)
  if (ask?.words !== words) return
  if (is) ask.allow()
  else ask.refuse()
}

/** The questions of another page, all there are; `answer` takes the person's word there. */
export function mirrorHandsAsks(
  all: readonly HandsAskTold[],
  answer: (ask: HandsAskTold, is: boolean) => void,
): void {
  const next = new Map<string, HandsAsk>()
  for (const told of all) {
    const { chat, words, yes } = told
    const stands = now.get(chat)
    const since = Date.now()
    const allow = () => {
      if (Date.now() - since >= MEANT_AFTER) answer(told, true)
    }
    const ask = { words, yes, allow, refuse: () => answer(told, false) }
    next.set(chat, stands?.words === words ? stands : ask)
  }
  now = next
  for (const watcher of watchers) watcher()
}

/** The questions that stand, by their chats. */
export const useHandsAsks = (): Asks => useSyncExternalStore(followHandsAsks, () => now)
