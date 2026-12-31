/**
 * What a program may read of a value, by what the value is: the things listed here, and of a thing it was given or has made,
 * what that holds itself. Everything else of a value (what made it, and by that all there is) is not there for it.
 */
import { Bound, Live, Maker } from './given.ts'
import { LISTS, TEXTS, TOLD } from './methods.ts'
import type { Run, Step } from './run.ts'
import { Fn, Thrown } from './run.ts'
import { textOf } from './text.ts'
import { near } from './words.ts'

/** So long a text, and so many in a list, a program may make. */
const MOST_TEXT = 4_000_000
const MOST_LIST = 1_000_000

type Slow = (self: never, args: readonly unknown[], run: Run, name: string) => Step<unknown>

interface Reads {
  readonly is: (value: unknown) => boolean
  readonly called: string
  /** What it says of itself, read as it is. */
  readonly holds: readonly string[]
  readonly methods: readonly string[]
  readonly slow?: Readonly<Record<string, Slow>>
}

const words = (all: string): readonly string[] => all.trim().split(/\s+/)
const AS = 'toString valueOf toLocaleString'

const READS: readonly Reads[] = [
  {
    is: (value) => typeof value === 'string',
    called: 'a text',
    holds: ['length'],
    methods:
      words(`at charAt charCodeAt codePointAt concat endsWith includes indexOf lastIndexOf localeCompare match matchAll
      normalize padEnd padStart repeat replace replaceAll search slice split startsWith substring substr toLowerCase toUpperCase
      toLocaleLowerCase toLocaleUpperCase trim trimEnd trimStart ${AS}`),
    slow: TEXTS,
  },
  {
    is: (value) => typeof value === 'number' || typeof value === 'bigint',
    called: 'a number',
    holds: [],
    methods: words(`toFixed toPrecision toExponential ${AS}`),
  },
  {
    is: (value) => typeof value === 'boolean',
    called: 'a yes or no',
    holds: [],
    methods: words(AS),
  },
  {
    is: Array.isArray,
    called: 'a list',
    holds: words('length index input groups'),
    methods:
      words(`at concat copyWithin entries fill flat includes indexOf join keys lastIndexOf pop push reverse shift slice
      splice toReversed toSpliced unshift values with ${AS}`),
    slow: LISTS,
  },
  {
    is: (value) => value instanceof Map,
    called: 'a map',
    holds: ['size'],
    methods: words('clear delete entries get has keys set values'),
    slow: TOLD,
  },
  {
    is: (value) => value instanceof Set,
    called: 'a set',
    holds: ['size'],
    methods:
      words(`add clear delete difference entries has intersection isDisjointFrom isSubsetOf isSupersetOf keys
      symmetricDifference union values`),
    slow: TOLD,
  },
  {
    is: (value) => value instanceof Date,
    called: 'a date',
    holds: [],
    methods: Object.getOwnPropertyNames(Date.prototype).filter((name) =>
      /^(?:get|set|to)[A-Z]/.test(name),
    ),
  },
  {
    is: (value) => value instanceof RegExp,
    called: 'a pattern',
    holds: words('source flags global ignoreCase multiline lastIndex'),
    methods: words('exec test toString'),
  },
  {
    is: (value) => value instanceof Error,
    called: 'an error',
    holds: words('name message cause'),
    methods: ['toString'],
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

function measured(self: unknown, name: string, args: readonly unknown[]): void {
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

/** The method `name` of a value that has it, taken with that value. */
function method(self: unknown, name: string, reads: Reads): Bound | undefined {
  // Of the table's own: what every thing inherits is no method of the program's.
  const slow = Object.hasOwn(reads.slow ?? {}, name) ? reads.slow?.[name] : undefined
  const isListed = reads.methods.includes(name)
  if (slow === undefined && !isListed) return undefined
  return new Bound(name, function* (args, run) {
    if (slow !== undefined && (!isListed || args.some(isCallable)))
      return held(yield* slow(self as never, args, run, name))
    measured(self, name, args)
    const own = Reflect.get(Object(self) as object, name) as (...args: unknown[]) => unknown
    const came = held<unknown>(Reflect.apply(own, self, args))
    held(self)
    return came
  })
}

export const isCallable = (value: unknown): boolean =>
  value instanceof Fn ||
  value instanceof Bound ||
  typeof value === 'function' ||
  (value instanceof Live && value.reach.call !== undefined)

/** What a function goes by. */
const nameOf = (fn: unknown): string =>
  fn instanceof Fn || fn instanceof Bound || typeof fn === 'function' ? fn.name : ''

/** Names that lead from any value to what made it. */
const OUT: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype'])

const keyOf = (key: unknown): string => (typeof key === 'symbol' ? '' : String(key))

const isPlace = (value: unknown, name: string): boolean =>
  (typeof value === 'string' || Array.isArray(value)) && /^\d+$/.test(name)

const own = (value: object, name: string): unknown =>
  !OUT.has(name) && Object.hasOwn(value, name)
    ? (value as Record<string, unknown>)[name]
    : undefined

/** A part of a thing that is elsewhere; or, where that is several things, what a list has, once they are all there. */
function ofLive({ reach }: Live, name: string, said: string, isValue: boolean): unknown {
  const part = reach.part(name, isValue)
  if (part !== undefined) return part
  const { each, call } = reach
  if (reach.isValue === true && call !== undefined)
    return Promise.resolve(call()).then((value) => read(value, name, said))
  if (each === undefined || !isOfLists(name)) throw new TypeError(reach.lacks(name))
  return new Bound(name, function* (args, run) {
    const all = [...((yield each()) as readonly unknown[])]
    return yield* run.call(read(all, name, said), args, name)
  })
}

/** Whether it is a value that is elsewhere, and is to be asked for before anything is done with it. */
export const isAway = (value: unknown): value is Live =>
  value instanceof Live && value.reach.isValue === true

/** What a value is, asked for where it is elsewhere. */
export function* asked(value: unknown): Step<unknown> {
  return isAway(value) ? yield Promise.resolve(value.reach.call?.()) : value
}

const isPlainThing = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype

/** So deep a thing that a function is told is looked into: `{ of: [{ name: note.name }] }`. */
const DEEP = 4

/** Whether it is one, or a thing or a list of the program's that has one in it. */
export function hasAway(value: unknown, deep = 0): boolean {
  if (isAway(value)) return true
  if (deep === DEEP) return false
  if (Array.isArray(value)) return value.some(isAway)
  return isPlainThing(value) && Object.values(value).some((one) => hasAway(one, deep + 1))
}

/** The same with what it has in it. */
export function* askedIn(value: unknown, deep = 0): Step<unknown> {
  if (isAway(value) || !hasAway(value, deep)) return yield* asked(value)
  if (Array.isArray(value)) {
    const all: unknown[] = []
    for (const one of value) all.push(yield* asked(one))
    return all
  }
  const told: Record<string, unknown> = {}
  for (const [name, one] of Object.entries(value as object))
    told[name] = yield* askedIn(one, deep + 1)
  return told
}

const isOfLists = (name: string): boolean =>
  READS.some(({ is, methods }) => is([]) && methods.includes(name)) || Object.hasOwn(LISTS, name)

/** What `value` holds by the name `key`; undefined, nothing. `said`: the value in the program's own words; `isValue`: the key was
 *  come to, and is no name the program has written out. */
export function read(value: unknown, key: unknown, said: string, isValue = false): unknown {
  const name = keyOf(key)
  if (value === null || value === undefined)
    throw new TypeError(`\`${said}\` is ${String(value)}: it has no \`${name}\``)
  if (value instanceof Maker) return own(value.makes.holds ?? {}, name)
  if (value instanceof Live) return ofLive(value, name, said, isValue)
  const reads = READS.find(({ is }) => is(value))
  if (reads !== undefined)
    return reads.holds.includes(name) || isPlace(value, name)
      ? Reflect.get(Object(value) as object, name)
      : method(value, name, reads)
  if (isCallable(value)) return name === 'name' ? nameOf(value) : undefined
  return own(value, name)
}

/** Puts something into a thing or a list of the program's; or into one that is elsewhere, which takes the promise it answers with. */
export function write(value: unknown, key: unknown, next: unknown, said: string): unknown {
  const name = keyOf(key)
  if (value instanceof Live) {
    if (value.reach.put === undefined) throw new TypeError(`\`${said}\` cannot be changed`)
    return value.reach.put(name, next)
  }
  if (value === null || typeof value !== 'object')
    throw new TypeError(`\`${said}\` is ${String(value)}: nothing can be put into it`)
  if (OUT.has(name)) throw new TypeError(`\`${name}\` is no name to put anything by`)
  if (Array.isArray(value) && /^\d+$/.test(name) && Number(name) > MOST_LIST)
    throw new RangeError('the list is too long')
  if (Object.isFrozen(value) || READS.some(({ is }) => !Array.isArray(value) && is(value)))
    throw new TypeError(`\`${said}\` cannot be changed`)
  ;(value as Record<string, unknown>)[name] = next
  return undefined
}

export function erase(value: unknown, key: unknown): boolean {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return false
  return Reflect.deleteProperty(value, keyOf(key))
}

/** Every name there is to read of a value. */
function offers(value: unknown, reads: Reads | undefined): readonly string[] {
  if (reads !== undefined) return [...reads.methods, ...Object.keys(reads.slow ?? {})]
  if (value instanceof Maker) return Object.keys(value.makes.holds ?? {})
  return typeof value !== 'object' || value === null || isCallable(value) ? [] : Object.keys(value)
}

/** What there is to call instead of what is not there. */
export function without(value: unknown, name: string, said: string): TypeError {
  const reads = READS.find(({ is }) => is(value))
  const instead = near(name, offers(value, reads))
  const about = reads === undefined ? '' : `, which is ${reads.called},`
  return new TypeError(
    `\`${said}\`${about} has no \`${name}\`${instead === null ? '' : `: \`${instead}\` is meant`}`,
  )
}

/** Everything in a value that has things in order. */
export function listed(value: unknown, said: string): Iterable<unknown> {
  if (typeof value === 'string') return value
  if (value !== null && typeof value === 'object' && Symbol.iterator in value)
    return value as Iterable<unknown>
  throw new TypeError(
    `\`${said}\` is no list: it is ${value === null || value === undefined ? String(value) : typeof value}`,
  )
}

/** The same of what may be elsewhere: it is waited for then. */
export function* gathered(value: unknown, said: string): Step<Iterable<unknown>> {
  if (value instanceof Live && value.reach.each !== undefined)
    return (yield value.reach.each()) as readonly unknown[]
  return listed(value, said)
}

/** What a `catch` is given. */
export const caught = (error: unknown): unknown => (error instanceof Thrown ? error.value : error)
