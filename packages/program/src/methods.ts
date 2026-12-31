/**
 * The methods of a program's lists and texts that call back into it. Each is written out here, since a call into the program
 * may take its time (a press in an app, an answer waited for) and the list waits for it: one after another, in order.
 */
import type { Run, Step } from './run.ts'
import { table } from './table.ts'
import { numberOf, textOf } from './text.ts'
import { asked } from './away.ts'

type List = readonly unknown[]
type Slow<S> = (self: S, args: List, run: Run, name: string) => Step<unknown>

/** What the program's function answers, asked for where it is elsewhere: `notes.filter((note) => note.isPinned)`. */
function* answered(run: Run, fn: unknown, args: List, name: string): Step<unknown> {
  return yield* asked(yield* run.call(fn, args, name))
}

/** Each of the list told to the program's function, until `ends` has an answer. */
function* each(
  [self, args, run, name]: Parameters<Slow<List>>,
  ends: (answer: unknown, one: unknown, at: number) => boolean,
): Step<number> {
  for (let at = 0; at < self.length; at += 1) {
    const one = self[at]
    if (ends(yield* answered(run, args[0], [one, at, self], name), one, at)) return at
  }
  return -1
}

/** The same from its end. */
function* eachBack(
  [self, args, run, name]: Parameters<Slow<List>>,
  ends: (answer: unknown) => boolean,
): Step<number> {
  for (let at = self.length - 1; at >= 0; at -= 1)
    if (ends(yield* answered(run, args[0], [self[at], at, self], name))) return at
  return -1
}

const isSo = Boolean
const never = () => false

function* folded(all: List, args: List, run: Run, name: string): Step<unknown> {
  const isBegun = args.length > 1
  if (!isBegun && all.length === 0)
    throw new TypeError(`\`${name}\` of an empty list needs a value to begin with`)
  let held = isBegun ? args[1] : all[0]
  for (let at = isBegun ? 0 : 1; at < all.length; at += 1)
    held = yield* answered(run, args[0], [held, all[at], at, all], name)
  return held
}

/** The language's own order, where none is said: by the words of each, nothing last. */
function byWords(a: unknown, b: unknown): number {
  if (a === undefined || b === undefined) return Number(a === undefined) - Number(b === undefined)
  const [x, y] = [textOf(a), textOf(b)]
  return x === y ? 0 : x < y ? -1 : 1
}

/** Sorted by the program's own word on which goes first, those that are equal in the order they were in. */
function* sorted(all: List, [by]: List, run: Run, name: string): Step<unknown[]> {
  if (by === undefined) return all.toSorted(byWords)
  if (all.length < 2) return [...all]
  const middle = all.length >> 1
  const left = yield* sorted(all.slice(0, middle), [by], run, name)
  const right = yield* sorted(all.slice(middle), [by], run, name)
  const out: unknown[] = []
  while (left.length > 0 && right.length > 0) {
    const isAfter = numberOf(yield* answered(run, by, [left[0], right[0]], name)) > 0
    out.push(isAfter ? right.shift() : left.shift())
  }
  return [...out, ...left, ...right]
}

export const LISTS: Readonly<Record<string, Slow<unknown[]>>> = table<
  Record<string, Slow<unknown[]>>
>({
  *forEach(...all) {
    yield* each(all, never)
    return undefined
  },
  *map(...all) {
    const out: unknown[] = []
    yield* each(all, (answer) => out.push(answer) < 0)
    return out
  },
  *flatMap(...all) {
    const out: unknown[] = []
    yield* each(all, (answer) => out.push(...(Array.isArray(answer) ? answer : [answer])) < 0)
    return out
  },
  *filter(...all) {
    const out: unknown[] = []
    yield* each(all, (answer, one) => isSo(answer) && out.push(one) < 0)
    return out
  },
  *find(...all) {
    return all[0][yield* each(all, isSo)]
  },
  *findIndex(...all) {
    return yield* each(all, isSo)
  },
  *findLast(...all) {
    return all[0][yield* eachBack(all, isSo)]
  },
  *findLastIndex(...all) {
    return yield* eachBack(all, isSo)
  },
  *some(...all) {
    return (yield* each(all, isSo)) >= 0
  },
  *every(...all) {
    return (yield* each(all, (answer) => !isSo(answer))) < 0
  },
  *reduce(...all) {
    return yield* folded(...all)
  },
  *reduceRight(self, args, run, name) {
    return yield* folded(self.toReversed(), args, run, name)
  },
  *sort(self, args, run, name) {
    const all = yield* sorted(self, args, run, name)
    self.splice(0, self.length, ...all)
    return self
  },
  *toSorted(self, args, run, name) {
    return yield* sorted(self, args, run, name)
  },
  // Written as this evaluator writes a value, and by no way of a thing's own.
  join: (self, [by]) => said(listOf(self).join(by === undefined ? ',' : textOf(by))),
  toString: (self: List) => said(listOf(self).join(',')),
})

/** What nobody has to wait for. */
// oxlint-disable-next-line require-yield -- it is a step as any other, which waits for nothing
function* said(words: string): Step<string> {
  return words
}

const listOf = (all: List): readonly string[] =>
  all.map((one) => (one === null || one === undefined ? '' : textOf(one)))

/** What was found put in place, by what the program makes of each. */
function* replaced(...[self, [what, by], run, name]: Parameters<Slow<string>>): Step<string> {
  const isAll = name.endsWith('All')
  const put = (makes: (...found: List) => string): string => {
    const sought = (what instanceof RegExp ? what : textOf(what)) as string
    return isAll ? self.replaceAll(sought, makes) : self.replace(sought, makes)
  }
  const found: List[] = []
  put((...one) => {
    found.push(one)
    return ''
  })
  const words: string[] = []
  for (const one of found) words.push(textOf(yield* answered(run, by, one, name)))
  return put(() => words.shift() ?? '')
}

export const TEXTS: Readonly<Record<string, Slow<string>>> = table({
  replace: replaced,
  replaceAll: replaced,
})

export const TOLD: Readonly<
  Record<string, Slow<ReadonlyMap<unknown, unknown> | ReadonlySet<unknown>>>
> = table<Record<string, Slow<ReadonlyMap<unknown, unknown> | ReadonlySet<unknown>>>>({
  *forEach(
    self: ReadonlyMap<unknown, unknown> | ReadonlySet<unknown>,
    [fn]: List,
    run: Run,
    name: string,
  ) {
    const all =
      self instanceof Map ? [...self] : [...(self as ReadonlySet<unknown>)].map((one) => [one, one])
    for (const [key, value] of all as [unknown, unknown][])
      yield* run.call(fn, [value, key, self], name)
    return undefined
  },
})
