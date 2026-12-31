/** What a program's signs do: sums, comparisons, and what a thing is. */
import { Maker } from './given.ts'
import { plainOf } from './text.ts'
import { held, isCallable } from './values.ts'

type Pair = (a: unknown, b: unknown) => unknown

/** Both as what they count as, so that no thing's own ways are asked. */
const on =
  (does: (a: never, b: never) => unknown): Pair =>
  (a, b) =>
    does(plainOf(a) as never, plainOf(b) as never)

const isThing = (value: unknown): boolean => value !== null && typeof value === 'object'

/** Two things are the same where they are one; else by what they are. */
const loosely: Pair = (a, b) =>
  // oxlint-disable-next-line eqeqeq -- the program's own sign
  isThing(a) && isThing(b) ? a === b : on((x: string, y: string) => x == y)(a, b)

/** `+`: a date is written, not counted, as the language has it. */
const joined: Pair = (a, b) => {
  const [x, y] = [a, b].map((one) => (one instanceof Date ? String(one) : plainOf(one))) as [
    number,
    number,
  ]
  return held(x + y)
}

export const PAIRS: Readonly<Record<string, Pair>> = {
  '+': joined,
  '-': on((a: number, b: number) => a - b),
  '*': on((a: number, b: number) => a * b),
  '/': on((a: number, b: number) => a / b),
  '%': on((a: number, b: number) => a % b),
  '**': on((a: number, b: number) => a ** b),
  '<': on((a: number, b: number) => a < b),
  '>': on((a: number, b: number) => a > b),
  '<=': on((a: number, b: number) => a <= b),
  '>=': on((a: number, b: number) => a >= b),
  '&': on((a: number, b: number) => a & b),
  '|': on((a: number, b: number) => a | b),
  '^': on((a: number, b: number) => a ^ b),
  '<<': on((a: number, b: number) => a << b),
  '>>': on((a: number, b: number) => a >> b),
  '>>>': on((a: number, b: number) => a >>> b),
  '===': (a, b) => a === b,
  '!==': (a, b) => a !== b,
  '==': loosely,
  '!=': (a, b) => loosely(a, b) !== true,
  in: (key, thing) => isThing(thing) && Object.hasOwn(thing as object, String(key)),
  instanceof: (value, maker) => {
    if (maker instanceof Maker) return maker.makes.is?.(value) === true
    throw new TypeError('after `instanceof` stands a name such as `Error`, `Map` or `Date`')
  },
}

const typeOf = (value: unknown): string =>
  isCallable(value) || (value instanceof Maker && value.makes.make !== undefined)
    ? 'function'
    : typeof value

export const SIGNS: Readonly<Record<string, (value: unknown) => unknown>> = {
  '-': (value) => -(plainOf(value) as number),
  '+': (value) => Number(plainOf(value)),
  '~': (value) => ~(plainOf(value) as number),
  '!': (value) => !value,
  void: () => undefined,
  typeof: typeOf,
}
