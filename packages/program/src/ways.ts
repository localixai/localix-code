/**
 * What a program may read and call of a value of the language's own, by what the value is: the names listed here, taken from the language and never from the value, and told so that
 * nothing the program has made has a say in how it is taken.
 */
import { LISTS, TEXTS, TOLD } from './methods.ts'
import type { Run, Step } from './run.ts'
import { table } from './table.ts'
import { numberOf, plainOf, textOf } from './text.ts'

/** So long a text, and so many in a list, a program may make. */
const MOST_TEXT = 4_000_000
export const MOST_LIST = 1_000_000

type Slow = (self: never, args: readonly unknown[], run: Run, name: string) => Step<unknown>
/** What a method of the language's own is told, so that nothing it is given has a say in how it is taken. */
type Takes = (args: readonly unknown[], name: string) => readonly unknown[]

export interface Reads {
  readonly is: (value: unknown) => boolean
  readonly called: string
  /** Where its methods are the language's own, whatever has been put into the value. */
  readonly of: object
  /** What it says of itself, read as it is. */
  readonly holds: readonly string[]
  readonly methods: readonly string[]
  readonly takes: Takes
  readonly slow?: Readonly<Record<string, Slow>>
}

const words = (all: string): readonly string[] => all.trim().split(/\s+/)
const AS = 'toString valueOf toLocaleString'

const plainly: Takes = (args) =>
  args.map((one) => (one instanceof RegExp || one === undefined ? one : plainOf(one)))
const asTheyAre: Takes = (args) => args

/** Which of what a list's method is told are places in it, or the words between: the rest are its things. */
const PLACES: Readonly<Record<string, readonly number[]>> = table({
  at: [0],
  copyWithin: [0, 1, 2],
  fill: [1, 2],
  flat: [0],
  includes: [1],
  indexOf: [1],
  lastIndexOf: [1],
  slice: [0, 1],
  splice: [0, 1],
  toSpliced: [0, 1],
  with: [0],
})
const inList: Takes = (args, name) =>
  args.map((one, at) =>
    one !== undefined && PLACES[name]?.includes(at) === true ? numberOf(one) : one,
  )

/** A set is put together with another set, and with nothing that only says that it is one. */
const withSets: Takes = (args, name) => {
  if (!/^(?:is|union|inter|diff|sym)/.test(name) || args[0] instanceof Set) return args
  throw new TypeError(`\`${name}\` is told another set`)
}

export const READS: readonly Reads[] = [
  {
    is: (value) => typeof value === 'string',
    called: 'a text',
    of: String.prototype,
    holds: ['length'],
    methods:
      words(`at charAt charCodeAt codePointAt concat endsWith includes indexOf lastIndexOf localeCompare match matchAll
      normalize padEnd padStart repeat replace replaceAll search slice split startsWith substring substr toLowerCase toUpperCase
      toLocaleLowerCase toLocaleUpperCase trim trimEnd trimStart ${AS}`),
    takes: plainly,
    slow: TEXTS,
  },
  {
    is: (value) => typeof value === 'number',
    called: 'a number',
    of: Number.prototype,
    holds: [],
    methods: words(`toFixed toPrecision toExponential ${AS}`),
    takes: plainly,
  },
  {
    is: (value) => typeof value === 'bigint',
    called: 'a number',
    of: BigInt.prototype,
    holds: [],
    methods: words(AS),
    takes: plainly,
  },
  {
    is: (value) => typeof value === 'boolean',
    called: 'a yes or no',
    of: Boolean.prototype,
    holds: [],
    methods: words('toString valueOf'),
    takes: plainly,
  },
  {
    is: Array.isArray,
    called: 'a list',
    of: Array.prototype,
    holds: words('length index input groups'),
    methods:
      words(`at concat copyWithin entries fill flat includes indexOf keys lastIndexOf pop push reverse shift slice
      splice toReversed toSpliced unshift values with`),
    takes: inList,
    slow: LISTS,
  },
  {
    is: (value) => value instanceof Map,
    called: 'a map',
    of: Map.prototype,
    holds: ['size'],
    methods: words('clear delete entries get has keys set values'),
    takes: asTheyAre,
    slow: TOLD,
  },
  {
    is: (value) => value instanceof Set,
    called: 'a set',
    of: Set.prototype,
    holds: ['size'],
    methods:
      words(`add clear delete difference entries has intersection isDisjointFrom isSubsetOf isSupersetOf keys
      symmetricDifference union values`),
    takes: withSets,
    slow: TOLD,
  },
  {
    is: (value) => value instanceof Date,
    called: 'a date',
    of: Date.prototype,
    holds: [],
    methods: Object.getOwnPropertyNames(Date.prototype).filter((name) =>
      /^(?:get|set|to)[A-Z]/.test(name),
    ),
    takes: plainly,
  },
  {
    is: (value) => value instanceof RegExp,
    called: 'a pattern',
    of: RegExp.prototype,
    holds: words('source flags global ignoreCase multiline lastIndex'),
    methods: words('exec test toString'),
    takes: (args) => args.map((one) => textOf(one)),
  },
  {
    is: (value) => value instanceof Error,
    called: 'an error',
    of: Error.prototype,
    holds: words('name message cause'),
    methods: ['toString'],
    takes: plainly,
  },
]

/** A regular expression is tried on a text no longer than this: one that is badly made may take for ever. */
const MOST_TRIED = 200_000
const TRIED: ReadonlySet<string> = new Set([
  'match',
  'matchAll',
  'replace',
  'replaceAll',
  'search',
  'split',
  'exec',
  'test',
])
const LONGER: ReadonlySet<string> = new Set(['repeat', 'padEnd', 'padStart'])

export function measured(self: unknown, name: string, args: readonly unknown[]): void {
  if (TRIED.has(name) && [self, ...args].some((one) => one instanceof RegExp)) {
    const text = typeof self === 'string' ? self : textOf(args[0] ?? '')
    if (text.length > MOST_TRIED)
      throw new RangeError(
        `\`${name}\` by a pattern takes a text of up to ${MOST_TRIED} characters: cut it first`,
      )
  }
  if (LONGER.has(name) && typeof self === 'string') {
    const count = Number(args[0]) * (name === 'repeat' ? self.length : 1)
    if (count > MOST_TEXT) throw new RangeError(`\`${name}\` would make too long a text`)
  }
}

/** Refuses what has grown past what a program may hold. */
export function held<T>(value: T): T {
  if (typeof value === 'string' && value.length > MOST_TEXT)
    throw new RangeError('the text is too long')
  if (Array.isArray(value) && value.length > MOST_LIST) throw new RangeError('the list is too long')
  return value
}
