/**
 * The names of the language itself that a program has, and what each holds: lists, texts, numbers, dates, sums, JSON. None of them
 * reaches the page, the net or the computer. What makes a promise elsewhere gives here what it would come to, since every
 * call has been waited for. What they are told is a plain value by the time the language's own ways have it: no thing a program has made has a say in how it is taken.
 */
import { Bound, Maker } from './given.ts'
import type { Method } from './given.ts'
import { jsonOf, numberOf, textOf } from './text.ts'
import { asked } from './away.ts'
import { filled, isThing, partsOf } from './things.ts'
import { listed } from './values.ts'
import { held } from './ways.ts'

/** A function of the language's that reckons: it is told numbers. */
const reckoned =
  (does: (...all: number[]) => unknown) =>
  (...all: readonly unknown[]): unknown =>
    does(...all.map(numberOf))

const numbers = Object.fromEntries(
  Object.getOwnPropertyNames(Math).map((name) => {
    const own: unknown = Reflect.get(Math, name)
    return [name, typeof own === 'function' ? reckoned(own as (...all: number[]) => unknown) : own]
  }),
)

const bound = (name: string, call: Method): Bound => new Bound(name, call)

/** So many of nothing (`{ length: 3 }`), or what a thing with an order has in it. */
const drawn = (all: unknown): unknown[] =>
  isThing(all)
    ? made([numberOf(Object.hasOwn(all, 'length') ? all['length'] : 0)])
    : [...listed(all, 'what a list is made from')]

const from = bound('from', function* ([all, fn], run) {
  const list = drawn(all)
  if (fn === undefined) return held(list)
  const out: unknown[] = []
  for (const [at, one] of list.entries())
    out.push(yield* asked(yield* run.call(fn, [one, at], 'Array.from')))
  return out
})

const groupBy = bound('groupBy', function* ([all, by], run) {
  const groups = new Map<string, unknown[]>()
  for (const [at, one] of [...listed(all, 'what is grouped')].entries()) {
    const key = textOf(yield* asked(yield* run.call(by, [one, at], 'Object.groupBy')))
    const group = groups.get(key) ?? []
    group.push(one)
    groups.set(key, group)
  }
  return filled({}, Object.fromEntries(groups))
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

/** The pairs a thing or a map is made from. */
const pairsOf = (all: unknown): [unknown, unknown][] =>
  all === undefined || all === null
    ? []
    : [...listed(all, 'what it is made from')].map((pair) => {
        const [key, value] = [...listed(pair, 'a pair')]
        return [key, value]
      })

/** Stays as it is from then on, where it is the program's. */
function frozen(value: unknown): unknown {
  return isThing(value) || Array.isArray(value) ? Object.freeze(value) : value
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
      keys: (value: unknown) => partsOf(value).map(([name]) => name),
      values: (value: unknown) => partsOf(value).map(([, one]) => one),
      entries: (value: unknown) => partsOf(value).map(([name, one]) => [name, one]),
      fromEntries: (all: unknown) =>
        filled({}, Object.fromEntries(pairsOf(all).map(([key, value]) => [textOf(key), value]))),
      assign: (to: unknown, ...all: readonly unknown[]) => filled(to, ...all),
      freeze: frozen,
      is: (a: unknown, b: unknown) => Object.is(a, b),
      hasOwn: (value: unknown, key: unknown) =>
        partsOf(value).some(([name]) => name === textOf(key)),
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
      parseInt: whole,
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
      fromCharCode: reckoned((...all) => String.fromCharCode(...all)),
      fromCodePoint: reckoned((...all) => String.fromCodePoint(...all)),
    },
  }),
  new Maker('Boolean', { call: (value: unknown) => Boolean(value) }),
]

const whole = (value: unknown, base?: unknown): number =>
  Number.parseInt(textOf(value), base === undefined ? undefined : numberOf(base))

const pattern = (source: unknown, flags?: unknown): RegExp =>
  source instanceof RegExp
    ? new RegExp(source.source, flags === undefined ? source.flags : textOf(flags))
    : new RegExp(textOf(source), flags === undefined ? undefined : textOf(flags))

/** `now`: the day and hour it is, for a date that is made of nothing. */
export function standard(now: () => number): Readonly<Record<string, unknown>> {
  /** By the time, by words, by another's time, or by its parts. */
  const dated = (...all: readonly unknown[]): Date => {
    const [first] = all
    const parts =
      all.length === 0
        ? [now()]
        : all.length === 1 && typeof first === 'string'
          ? [first]
          : all.map(numberOf)
    return Reflect.construct(Date, parts) as Date
  }
  const makers = [
    ...reckons(),
    new Maker('Date', {
      make: dated,
      is: (value) => value instanceof Date,
      holds: {
        now: () => now(),
        parse: (text: unknown) => Date.parse(textOf(text)),
        UTC: reckoned((...all) => Date.UTC(...(all as [number, number]))),
      },
    }),
    new Maker('RegExp', { call: pattern, make: pattern, is: (value) => value instanceof RegExp }),
    new Maker('Map', {
      make: (all?: unknown) => new Map(pairsOf(all)),
      is: (value) => value instanceof Map,
    }),
    new Maker('Set', {
      make: (all?: unknown) =>
        new Set(all === undefined || all === null ? [] : listed(all, 'what a set is made from')),
      is: (value) => value instanceof Set,
    }),
    new Maker('Promise', {
      holds: {
        all: (all: unknown) => [...listed(all, 'what is waited for')],
        race: (all: unknown) => [...listed(all, 'what is waited for')][0],
        resolve: (value: unknown) => value,
        allSettled: (all: unknown) =>
          [...listed(all, 'what is waited for')].map((value) => ({ status: 'fulfilled', value })),
      },
    }),
    ...['Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError'].map(failed),
  ]
  return {
    ...Object.fromEntries(makers.map((maker) => [Maker.nameOf(maker), maker])),
    undefined,
    NaN,
    Infinity,
    parseInt: whole,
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
