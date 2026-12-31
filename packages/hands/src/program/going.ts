/**
 * A program under way: what it has done, printed and looked at so far, and what is said of that once its call is answered.
 */
import type { Outcome, Refused } from '@localix-code/program'

import type { Done, PagePort, Picture } from '../page.ts'

export type Over = { readonly outcome: Outcome } | { readonly refused: Refused }

/** A window a program has read, or a part of it: as it was told, and, where that was all of it, as it was. */
export interface Look {
  readonly key: string
  readonly whole: string | null
  readonly shown: string
  readonly epoch: string
}

/** A program under way. */
export interface Going {
  /** What tells it from every other one. */
  readonly id: number
  /** What it printed, for as far as that is told, and how much there was of it in all. */
  readonly printed: string[]
  said: number
  /** The outlines it has looked at, which the agent has read where it printed them. */
  readonly looks: Look[]
  picture: Picture | null
  acts: number
  /** So many times something was done or tried: what was read of a window before that is read anew. */
  moves: number
  /** What it does, or did last. */
  does: string
  /** Something was done in a window, which is told then; and one was read. */
  isInWindow: boolean
  hasLooked: boolean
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
  /** The question of its own they have said yes to last, until a command is borne out by it; null, none. */
  agreed: string | null
  /** A list held more than was gone through. */
  isCut: boolean
  /** Why nothing more is done for it; null, it goes on. */
  stop: string | null
  /** When it is ended if it goes on by then. */
  end: number
  readonly goesOn: (() => void) | undefined
  over: Promise<Over>
}

let begun = 0

/** One that has just begun. `goesOn` throws once nothing more may be done for it. */
export const nothingDone = (end: number, goesOn: (() => void) | undefined): Going => ({
  id: (begun += 1),
  printed: [],
  said: 0,
  looks: [],
  picture: null,
  acts: 0,
  moves: 0,
  does: '',
  isInWindow: false,
  hasLooked: false,
  last: null,
  took: new Map(),
  adds: new Set(),
  idle: null,
  isAgreed: false,
  agreed: null,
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

/** Keeps what it prints, but for what nobody is told: a program may print more than there is room for. */
export function prints(going: Going, line: string): void {
  if (going.said < MOST_SAID) going.printed.push(line)
  // Each stands on a line of its own.
  going.said += line.length + (going.said === 0 ? 0 : 1)
}

/** What it has printed, as its call is answered; null, nothing. */
export function printedOf({ printed, said }: Pick<Going, 'printed' | 'said'>): string | null {
  if (printed.length === 0) return null
  const text = printed.join('\n')
  if (said <= MOST_SAID) return `${PRINTED}\n${text}`
  return `${PRINTED}\n${text.slice(0, MOST_SAID)}\n… ${said - MOST_SAID} more characters: print less, by \`filter\` and \`slice\``
}

/** What there is to say of one that goes on. */
export function still(going: Going): Done {
  const so = `The program still runs: ${going.acts} done, now: ${going.does}. Call again with no \`program\` to wait on, or with \`stop\` to end it.`
  return { report: joined([so, printedOf(going)]), state: null, missed: false, goesOn: true }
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
