/** A session as the shelf at the screen's edge has it (`shelf.tsx`): what leads it, how it stands, and its last words. Pure. */
import type { ReactNode } from 'react'

import type { SessionMarkProps } from '../controls/session-mark.tsx'

/** At work, waiting for the person, with an answer nobody has read, or none of it. */
export type Standing = 'works' | 'asks' | 'said' | 'rests'

export interface ShelfItem {
  readonly id: string
  readonly name: string
  readonly is: Standing
  /** What it asks, or said last; until it has, what it is at. */
  readonly says: string
  readonly led: Pick<SessionMarkProps, 'of' | 'svg'>
  /** A question that a yes or a no answers, here, over whatever they are at; absent, it is answered in its chat, which comes out as they come to it. */
  readonly answers?: { readonly yes: string; readonly say: (is: boolean) => void }
  /** What it asks is known here; until it is, there is nothing to put. */
  readonly isAsked?: true
  /** When the person asked for what it is at, ms since the epoch. */
  readonly since?: number
  /** Ends its work. */
  readonly stop?: () => void
}

/** What a call is at: nobody is heard yet, the person is, the agent is, it works, or the microphone is shut. */
export type CallPhase = 'ready' | 'listens' | 'speaks' | 'works' | 'held'

/** The call the person is on, as the shelf has it. */
export interface OnCall {
  /** The session it is with; null, one that is none yet. */
  readonly of: string | null
  readonly name: string
  readonly phase: CallPhase
  /** How long it lasts, ticking. */
  readonly clock: ReactNode
  /** What is said now, by the person (`isHeard`) or the agent; empty, nothing. */
  readonly says: string
  readonly isHeard: boolean
  /** Its session, which stands at the call and not among the others. */
  readonly item?: ShelfItem | undefined
  /** What is asked by the bar itself while nobody is at the shelf, by its own session or another: the voice may answer. */
  readonly asks?: ShelfItem | undefined
  readonly hold: () => void
  readonly end: () => void
  /** Hears how loud the person is, until the returned call. */
  readonly loud?: (tell: (level: number) => void) => () => void
}

/** At rest a strip; the sessions' marks, as the pointer comes to it; and what is beside one, as it stays there. */
export type Stage = 'rest' | 'marks' | 'card'

export const WORDS: { readonly [S in Standing]: string } = {
  works: 'Working',
  asks: 'Asks you',
  said: 'Done',
  rests: 'Ready',
}

export const CALL_WORDS: { readonly [C in CallPhase]: string } = {
  ready: 'On a call',
  listens: 'Listening',
  speaks: 'Speaking',
  works: 'Working',
  held: 'On hold',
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
