/**
 * A value in words: as a program writes it into a text, and as its answer is told. What is long is told in lines, a thing a
 * line, since whoever reads it pays for each sign.
 */
import { Bound, Maker, TOLD } from './given.ts'
import { Fn } from './run.ts'

const isPlain = (value: unknown): boolean => value === null || typeof value !== 'object'

const wordsOf = (thing: object): string | null =>
  TOLD in thing && typeof thing[TOLD] === 'string' ? thing[TOLD] : null

/** What is told in one word however much is in it; undefined, it is told by what it holds. */
function wordOf(one: object): unknown {
  const words = wordsOf(one)
  if (words !== null) return words
  if (one instanceof Date) return Number.isNaN(one.getTime()) ? null : one.toISOString()
  if (one instanceof RegExp || one instanceof Maker) return String(one)
  return one instanceof Error ? `${one.name}: ${one.message}` : undefined
}

/** JSON of what may hold itself, a function, a map or a set. */
export function jsonOf(value: unknown, space?: number): string {
  const over = new Set<unknown>()
  const told = (one: unknown): unknown => {
    if (one instanceof Fn || one instanceof Bound || typeof one === 'function') return undefined
    if (isPlain(one)) return typeof one === 'bigint' ? String(one) : one
    if (over.has(one)) return '…'
    const word = wordOf(one as object)
    if (word !== undefined) return word
    over.add(one)
    const as =
      one instanceof Map
        ? Object.fromEntries([...one].map(([key, held]) => [String(key), told(held)]))
        : one instanceof Set || Array.isArray(one)
          ? [...(one as Iterable<unknown>)].map((held) => told(held) ?? null)
          : Object.fromEntries(
              Object.entries(one as object).map(([key, held]) => [key, told(held)]),
            )
    over.delete(one)
    return as
  }
  return JSON.stringify(told(value), null, space) ?? 'undefined'
}

/** As it stands in a text the program makes (`${value}`, `'' + value`). */
export function textOf(value: unknown): string {
  if (value instanceof Fn || value instanceof Bound) return `function ${value.name}`
  if (typeof value === 'function') return `function ${value.name}`
  if (Array.isArray(value))
    return value
      .map((one: unknown) => (one === null || one === undefined ? '' : textOf(one)))
      .join()
  if (value instanceof Date || value instanceof RegExp) return String(value)
  if (value instanceof Error) return `${value.name}: ${value.message}`
  return isPlain(value) ? String(value) : (wordsOf(value as object) ?? jsonOf(value))
}

/** One of a list, on its line. */
const lineOf = (one: unknown): string =>
  isPlain(one) ? textOf(one) : (wordsOf(one as object) ?? jsonOf(one))

/** As it is told in an answer: words as they are, a list a line each, anything else as JSON. */
export function toldOf(value: unknown): string {
  if (typeof value === 'string') return value
  if (value instanceof Set) return toldOf([...value])
  if (!Array.isArray(value)) return lineOf(value)
  if (value.length === 0) return '[]'
  return value.map((one: unknown) => lineOf(one).replaceAll('\n', ' ⏎ ')).join('\n')
}

/** What it counts as where it is reckoned with or compared: a date its time, a thing its words. */
export function plainOf(value: unknown): unknown {
  if (value instanceof Date) return value.getTime()
  return isPlain(value) && typeof value !== 'function' ? value : textOf(value)
}
