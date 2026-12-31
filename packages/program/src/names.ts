/**
 * The names of the language itself that a program has, and what each holds: lists, texts, numbers, dates, sums, JSON. None of them
 * reaches the page, the net or the computer. What makes a promise elsewhere gives here what it would come to, since every
 * call has been waited for.
 */
import { Bound, Maker } from './given.ts'
import type { Method } from './given.ts'
import { jsonOf, plainOf, textOf } from './text.ts'
import { held, listed } from './values.ts'

const numbers = Object.fromEntries(
  Object.getOwnPropertyNames(Math).map((name) => [name, Reflect.get(Math, name) as unknown]),
)

const numberOf = (value: unknown): number => Number(plainOf(value))

const bound = (name: string, call: Method): Bound => new Bound(name, call)

/** So many of nothing (`{ length: 3 }`), or what a thing with an order has in it. */
function drawn(all: unknown): unknown[] {
  if (typeof all !== 'object' || all === null || Symbol.iterator in all)
    return [...listed(all, 'what a list is made from')]
  return made([Number('length' in all ? all.length : 0)])
}

const from = bound('from', function* ([all, fn], run) {
  const list = drawn(all)
  if (fn === undefined) return held(list)
  const out: unknown[] = []
  for (const [at, one] of list.entries()) out.push(yield* run.call(fn, [one, at], 'Array.from'))
  return out
})

const groupBy = bound('groupBy', function* ([all, by], run) {
  const groups: Record<string, unknown[]> = {}
  for (const [at, one] of [...listed(all, 'what is grouped')].entries()) {
    const key = String(yield* run.call(by, [one, at], 'Object.groupBy'))
    ;(groups[key] ??= []).push(one)
  }
  return groups
})

const failed = (name: string): Maker =>
  new Maker(name, {
    call: (message?: unknown) => named(name, message),
    make: (message?: unknown) => named(name, message),
    is: (value) => value instanceof Error && (name === 'Error' || value.name === name),
  })
const named = (name: string, message: unknown): Error => {
  const error = new Error(message === undefined ? '' : textOf(message))
  error.name = name
  return error
}

/** What reckons with numbers, texts, lists and things. */
const reckons = (): readonly Maker[] => [
  new Maker('Math', { holds: numbers }),
  new Maker('JSON', {
    holds: {
      parse: (text: unknown) => JSON.parse(textOf(text)) as unknown,
      stringify: (value: unknown, _only?: unknown, space?: unknown) =>
        jsonOf(value, typeof space === 'number' ? space : undefined),
    },
  }),
  new Maker('Object', {
    call: (value: unknown) => value,
    is: (value) => typeof value === 'object' && value !== null,
    holds: {
      keys: (value: object) => Object.keys(value),
      values: (value: object) => Object.values(value) as unknown[],
      entries: (value: object) => Object.entries(value),
      fromEntries: (all: Iterable<readonly [string, unknown]>) => Object.fromEntries(all),
      assign: (to: object, ...all: readonly object[]) => Object.assign(to, ...all) as unknown,
      freeze: (value: unknown) => Object.freeze(value),
      is: (a: unknown, b: unknown) => Object.is(a, b),
      hasOwn: (value: object, key: string) => Object.hasOwn(value, key),
      groupBy,
    },
  }),
  new Maker('Array', {
    call: (...all: readonly unknown[]) => made(all),
    make: (...all: readonly unknown[]) => made(all),
    is: Array.isArray,
    holds: {
      isArray: (value: unknown) => Array.isArray(value),
      of: (...all: readonly unknown[]) => all,
      from,
    },
  }),
  new Maker('Number', {
    call: (...all: readonly unknown[]) => (all.length === 0 ? 0 : numberOf(all[0])),
    holds: {
      isFinite: (value: unknown) => Number.isFinite(value),
      isInteger: (value: unknown) => Number.isInteger(value),
      isNaN: (value: unknown) => Number.isNaN(value),
      isSafeInteger: (value: unknown) => Number.isSafeInteger(value),
      parseFloat: (value: unknown) => Number.parseFloat(textOf(value)),
      parseInt: (value: unknown, base?: number) => Number.parseInt(textOf(value), base),
      MAX_SAFE_INTEGER: Number.MAX_SAFE_INTEGER,
      MIN_SAFE_INTEGER: Number.MIN_SAFE_INTEGER,
      MAX_VALUE: Number.MAX_VALUE,
      EPSILON: Number.EPSILON,
      POSITIVE_INFINITY: Infinity,
      NEGATIVE_INFINITY: -Infinity,
      NaN,
    },
  }),
  new Maker('String', {
    call: (...all: readonly unknown[]) => (all.length === 0 ? '' : textOf(all[0])),
    holds: {
      fromCharCode: (...all: readonly number[]) => String.fromCharCode(...all),
      fromCodePoint: (...all: readonly number[]) => String.fromCodePoint(...all),
    },
  }),
  new Maker('Boolean', { call: (value: unknown) => Boolean(value) }),
]

/** `now`: the time, for a date that is made of nothing. */
export function standard(now: () => number): Readonly<Record<string, unknown>> {
  const dated = (...args: readonly never[]): Date =>
    Reflect.construct(Date, args.length === 0 ? [now()] : args) as Date
  const makers = [
    ...reckons(),
    new Maker('Date', {
      make: dated,
      is: (value) => value instanceof Date,
      holds: {
        now: () => now(),
        parse: (text: unknown) => Date.parse(textOf(text)),
        UTC: (...all: readonly number[]) => Date.UTC(...(all as [number, number])),
      },
    }),
    new Maker('RegExp', {
      call: (pattern: string, flags?: string) => new RegExp(pattern, flags),
      make: (pattern: string, flags?: string) => new RegExp(pattern, flags),
      is: (value) => value instanceof RegExp,
      holds: {},
    }),
    new Maker('Map', {
      make: (all?: Iterable<readonly [unknown, unknown]>) => new Map(all),
      is: (value) => value instanceof Map,
    }),
    new Maker('Set', {
      make: (all?: Iterable<unknown>) => new Set(all),
      is: (value) => value instanceof Set,
    }),
    new Maker('Promise', {
      holds: {
        all: (all: Iterable<unknown>) => [...all],
        race: (all: Iterable<unknown>) => [...all][0],
        resolve: (value: unknown) => value,
        allSettled: (all: Iterable<unknown>) =>
          [...all].map((value) => ({ status: 'fulfilled', value })),
      },
    }),
    ...['Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError'].map(failed),
  ]
  return {
    ...Object.fromEntries(makers.map((maker) => [maker.name, maker])),
    undefined,
    NaN,
    Infinity,
    parseInt: (value: unknown, base?: number) => Number.parseInt(textOf(value), base),
    parseFloat: (value: unknown) => Number.parseFloat(textOf(value)),
    isNaN: (value: unknown) => Number.isNaN(numberOf(value)),
    isFinite: (value: unknown) => Number.isFinite(numberOf(value)),
    encodeURIComponent: (value: unknown) => encodeURIComponent(textOf(value)),
    decodeURIComponent: (value: unknown) => decodeURIComponent(textOf(value)),
    structuredClone: (value: unknown) => JSON.parse(jsonOf(value)) as unknown,
  }
}

/** `Array(3)` is three empty places, `Array(1, 2)` a list of those. */
function made(all: readonly unknown[]): unknown[] {
  const [length] = all
  if (all.length !== 1 || typeof length !== 'number') return [...all]
  if (length > 1e6) throw new RangeError('the list is too long')
  return Array.from({ length }, () => undefined)
}
