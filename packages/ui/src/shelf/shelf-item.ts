/** A session as the shelf at the screen's edge has it (`shelf.tsx`): what leads it, how it stands, and its last words. Pure. */
import type { SessionMarkProps } from '../controls/session-mark.tsx'

/** At work, waiting for the person, with an answer nobody has read, or none of it. */
export type Standing = 'works' | 'asks' | 'said' | 'rests'

export interface ShelfItem {
  readonly id: string
  readonly name: string
  readonly is: Standing
  /** What it asks, or said last; until it has, what it is at. */
  readonly says: string
  readonly led: Pick<SessionMarkProps, 'of' | 'svg' | 'picture'>
  /** A question that a yes or a no answers, here, over whatever they are at; absent, it is answered in its chat. */
  readonly answers?: { readonly yes: string; readonly say: (is: boolean) => void }
  /** Ends its work. */
  readonly stop?: () => void
}

/** The call the person is on, if they are: who is heard now, or that it is on hold. */
export type OnCall = 'listens' | 'speaks' | 'held'

/** Which edge of the screen it is at. Everything else is told along that edge and inward from it. */
export const EDGES = ['right', 'left', 'top', 'bottom'] as const
export type Edge = (typeof EDGES)[number]

/** At rest a strip; the sessions' marks, as the pointer comes to it; and the card of one, as it stays there. */
export type Stage = 'rest' | 'marks' | 'card'

export const WORDS: { readonly [S in Standing]: string } = {
  works: 'Working',
  asks: 'Asks you',
  said: 'Done',
  rests: 'Ready',
}

export const CALLS: { readonly [C in OnCall]: string } = {
  listens: 'On a call, listening',
  speaks: 'On a call, speaking',
  held: 'The call is on hold',
}

/** As many as stand without scrolling: those that wait for the person are never the ones left out. */
export const MOST = 8

const WEIGHT: { readonly [S in Standing]: number } = { asks: 0, said: 1, works: 2, rests: 3 }

/** The ones that stand there, in the order they were given, so that a mark keeps its place while its session goes on. */
export function onShelf(all: readonly ShelfItem[]): readonly ShelfItem[] {
  if (all.length <= MOST) return all
  const kept = new Set(all.toSorted((a, b) => WEIGHT[a.is] - WEIGHT[b.is]).slice(0, MOST))
  return all.filter((item) => kept.has(item))
}
