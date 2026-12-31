/**
 * What a program may read of a value, by what the value is: the things listed here, and of a thing it was given or has made,
 * what that holds itself. Everything else of a value (what made it, and by that all there is) is not there for it.
 */
import { Bound, Live, Maker, TOLD } from './given.ts'
import { LISTS } from './methods.ts'
import { Fn, Thrown } from './run.ts'
import type { Step } from './run.ts'
import { numberOf, textOf } from './text.ts'
import { isThing, OUT, partsOf } from './things.ts'
import type { Reads } from './ways.ts'
import { held, measured, MOST_LIST, READS } from './ways.ts'
import { near } from './words.ts'

/** The method `name` of a value that has it, taken with that value. */
function method(self: unknown, name: string, reads: Reads): Bound | undefined {
  // Of the table's own: what every thing inherits is no method of the program's.
  const slow = Object.hasOwn(reads.slow ?? {}, name) ? reads.slow?.[name] : undefined
  const isListed = reads.methods.includes(name)
  if (slow === undefined && !isListed) return undefined
  return new Bound(name, function* (args, run) {
    if (slow !== undefined && (!isListed || args.some(isCallable)))
      return held(yield* slow(self as never, args, run, name))
    const told = reads.takes(args, name)
    measured(self, name, told)
    const own = Reflect.get(reads.of, name) as (...args: unknown[]) => unknown
    const came = held<unknown>(Reflect.apply(own, self, told))
    held(self)
    return came
  })
}

export const isCallable = (value: unknown): boolean =>
  value instanceof Fn ||
  value instanceof Bound ||
  typeof value === 'function' ||
  (value instanceof Live && Live.reachOf(value).call !== undefined)

const keyOf = (key: unknown): string => (typeof key === 'symbol' ? '' : textOf(key))

const isPlace = (value: unknown, name: string): boolean =>
  (typeof value === 'string' || Array.isArray(value)) && /^\d+$/.test(name)

const own = (value: unknown, name: string): unknown =>
  isThing(value) && !OUT.has(name) && Object.hasOwn(value, name) ? value[name] : undefined

/** A part of a thing that is elsewhere; or, where that is several things, what a list has, once they are all there. */
function ofLive(live: Live, name: string, said: string, isValue: boolean): unknown {
  const reach = Live.reachOf(live)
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

/** Whether every list has it. */
export const isOfLists = (name: string): boolean =>
  READS.some(({ is, methods }) => is([]) && methods.includes(name)) || Object.hasOwn(LISTS, name)

/** What `value` holds by the name `key`; undefined, nothing. `said`: the value in the program's own words; `isValue`: the key was
 *  come to, and is no name the program has written out. */
export function read(value: unknown, key: unknown, said: string, isValue = false): unknown {
  const name = keyOf(key)
  if (value === null || value === undefined)
    throw new TypeError(`\`${said}\` is ${String(value)}: it has no \`${name}\``)
  if (value instanceof Maker) {
    const { holds = {} } = Maker.makesOf(value)
    return Object.hasOwn(holds, name) ? holds[name] : undefined
  }
  if (value instanceof Live) return ofLive(value, name, said, isValue)
  const reads = READS.find(({ is }) => is(value))
  if (reads !== undefined)
    return reads.holds.includes(name) || isPlace(value, name)
      ? Reflect.get(Object(value) as object, name)
      : method(value, name, reads)
  if (isCallable(value))
    return name === 'name' ? textOf(value).replace(/^function /, '') : undefined
  // What it was given says what it is by all its names: one it does not have is a slip, and no part that is left out.
  if (isGiven(value) && !Object.hasOwn(value, name)) throw without(value, name, said)
  return own(value, name)
}

/** Whether it is a thing of whoever runs the program, with a word of its own for what it is. */
const isGiven = (value: unknown): value is object =>
  typeof value === 'object' && value !== null && TOLD in value

/** Puts something into a list: at a place, or as how long it is. */
function writeList(list: unknown[], name: string, next: unknown, said: string): void {
  const isPlaced = /^\d+$/.test(name)
  if (!isPlaced && name !== 'length')
    throw new TypeError(`\`${said}\` is a list: things are put into it by their place`)
  if (Number(isPlaced ? name : numberOf(next)) > MOST_LIST)
    throw new RangeError('the list is too long')
  if (isPlaced) list[Number(name)] = next
  else list.length = numberOf(next)
}

/** Puts something into a thing or a list of the program's; or into one that is elsewhere, which takes the promise it answers with. */
export function write(value: unknown, key: unknown, next: unknown, said: string): unknown {
  const name = keyOf(key)
  if (value instanceof Live) {
    const { put } = Live.reachOf(value)
    if (put === undefined) throw new TypeError(`\`${said}\` cannot be changed`)
    return put(name, next)
  }
  if (value === null || typeof value !== 'object')
    throw new TypeError(`\`${said}\` is ${textOf(value)}: nothing can be put into it`)
  if (OUT.has(name)) throw new TypeError(`\`${name}\` is no name to put anything by`)
  if (!Object.isFrozen(value) && Array.isArray(value)) writeList(value, name, next, said)
  else if (!Object.isFrozen(value) && isThing(value)) value[name] = next
  else throw new TypeError(`\`${said}\` cannot be changed`)
  return undefined
}

export function erase(value: unknown, key: unknown): boolean {
  if (!(isThing(value) || Array.isArray(value)) || Object.isFrozen(value)) return false
  return Reflect.deleteProperty(value, keyOf(key))
}

/** Every name there is to read of a value. */
function offers(value: unknown, reads: Reads | undefined): readonly string[] {
  if (reads !== undefined) return [...reads.methods, ...Object.keys(reads.slow ?? {})]
  if (value instanceof Maker) return Object.keys(Maker.makesOf(value).holds ?? {})
  return partsOf(value).map(([name]) => name)
}

/** What there is to call instead of what is not there. */
export function without(value: unknown, name: string, said: string): TypeError {
  const reads = READS.find(({ is }) => is(value))
  const all = offers(value, reads)
  const instead = near(name, all)
  const about = reads === undefined ? '' : `, which is ${reads.called},`
  const has = isGiven(value) ? `: it has ${all.join(', ')}` : ''
  return new TypeError(
    `\`${said}\`${about} has no \`${name}\`${instead === null ? has : `: \`${instead}\` is meant`}`,
  )
}

/** Everything in a value that has things in order. */
export function listed(value: unknown, said: string): Iterable<unknown> {
  if (typeof value === 'string') return value
  if (Array.isArray(value) || value instanceof Map || value instanceof Set || isGoing(value))
    return value as Iterable<unknown>
  throw new TypeError(
    `\`${said}\` is no list: it is ${value === null || value === undefined ? String(value) : typeof value}`,
  )
}

/** What a list's `entries` and a map's `keys` answer with. */
const GOING: ReadonlySet<unknown> = new Set(
  [[].values(), new Map().values(), new Set().values(), ''.matchAll(/a/g)].map(
    (one) => Object.getPrototypeOf(one) as unknown,
  ),
)
const isGoing = (value: unknown): boolean =>
  typeof value === 'object' && value !== null && GOING.has(Object.getPrototypeOf(value))

/** The same of what may be elsewhere: it is waited for then. */
export function* gathered(value: unknown, said: string): Step<Iterable<unknown>> {
  if (value instanceof Live) {
    const { each } = Live.reachOf(value)
    if (each !== undefined) return (yield each()) as readonly unknown[]
  }
  return listed(value, said)
}

/** What a `catch` is given: what the program threw, whatever that is, and else an error, though what it was given has failed with words alone. */
export function caught(error: unknown): unknown {
  if (error instanceof Thrown) return error.value
  return error instanceof Error ? error : new Error(textOf(error))
}
