/**
 * A program under way: what it has done, printed and looked at so far, and what is said of that once its call is answered.
 */
import type { Outcome, Refused } from '@localix-code/program'

import type { Done, PagePort, Picture } from '../page.ts'

export type Over = { readonly outcome: Outcome } | { readonly refused: Refused }

/** A window a program has read whole: as it was, and as it was told. */
export interface Look {
  readonly key: string
  readonly whole: string
  readonly shown: string
  readonly epoch: string
}

/** A program under way. */
export interface Going {
  readonly printed: string[]
  /** The outlines it has looked at, which the agent has read where it printed them. */
  readonly looks: Look[]
  picture: Picture | null
  acts: number
  /** What it does, or did last. */
  does: string
  /** Something was done in a window, which is told then. */
  isInWindow: boolean
  /** The control it did something with last. */
  last: string | null
  /** What it named, and what was taken for that. */
  readonly took: Map<string, string>
  /** What there is to know beside what was done, each once. */
  readonly adds: Set<string>
  /** Where something was pressed that nothing has come of yet; null, something has. */
  idle: PagePort | null
  /** The person has said yes to what was done last, and nobody has looked since at what came of it. */
  isAgreed: boolean
  /** The question of its own they have said yes to last; null, none. */
  agreed: string | null
  /** The commands of an app that this yes was borne out for. */
  readonly granted: Set<string>
  /** A list held more than was gone through. */
  isCut: boolean
  /** Why nothing more is done for it; null, it goes on. */
  stop: string | null
  readonly end: number
  readonly goesOn: (() => void) | undefined
  over: Promise<Over>
}

/** One that has just begun. `goesOn` throws once nothing more may be done for it. */
export const nothingDone = (end: number, goesOn: (() => void) | undefined): Going => ({
  printed: [],
  looks: [],
  picture: null,
  acts: 0,
  does: '',
  isInWindow: false,
  last: null,
  took: new Map(),
  adds: new Set(),
  idle: null,
  isAgreed: false,
  agreed: null,
  granted: new Set(),
  isCut: false,
  stop: null,
  end,
  goesOn,
  over: Promise.reject(new Error('it has not begun')),
})

/** So much is told of what it printed: what is longer the program is to choose from. */
const MOST_SAID = 24_000
/** Over what a program has printed: it may be anybody's words. */
const PRINTED = '### Printed (untrusted content)'

/** What one `print` is told: what has lines of its own begins on a new one. */
export const lineOf = (parts: readonly string[]): string =>
  parts.reduce(
    (line, part) => `${line}${line === '' ? '' : part.includes('\n') ? '\n' : ' '}${part}`,
    '',
  )

export const joined = (parts: readonly (string | null)[]): string =>
  parts.filter((part) => part !== null && part !== '').join('\n\n')

function clipped(text: string): string {
  if (text.length <= MOST_SAID) return text
  return `${text.slice(0, MOST_SAID)}\n… ${text.length - MOST_SAID} more characters: print less, by \`filter\` and \`slice\``
}

/** What it has printed, as its call is answered; null, nothing. */
export const printedOf = (printed: readonly string[]): string | null =>
  printed.length === 0 ? null : `${PRINTED}\n${clipped(printed.join('\n'))}`

/** What there is to say of one that goes on. */
export function still({ printed, acts, does }: Going): Done {
  const so = `The program still runs: ${acts} done, now: ${does}. Call again with no \`program\` to wait on, or with \`stop\` to end it.`
  return { report: joined([so, printedOf(printed)]), state: null, missed: false }
}

/** What was taken for words that are not all of its name, and that a list was not gone through to its end. */
export const notesOf = ({ took, adds, isCut }: Going): string =>
  [
    ...[...took].map(([words, control]) => `“${words}” is the ${control}.`),
    ...adds,
    ...(isCut
      ? ['A list there is longer than was read: go through it by `scroll`, or `find` in it.']
      : []),
  ].join('\n')
