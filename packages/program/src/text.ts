/**
 * A value in words: as a program writes it into a text, and as its answer is told. What is long is told in lines, a thing a
 * line, since whoever reads it pays for each sign. A list that has another in it twice, and that one another, has more parts than anybody can write:
 * they are counted as they are written.
 */
import { Bound, Maker, TOLD } from './given.ts'
import { Fn } from './run.ts'

/** So many parts, and letters, one value is written in at most. */
const MOST_PARTS = 500_000
const MOST_LETTERS = 8_000_000

/** How a moment is written, where it is one. */
type Moment = (at: Date) => string
const inJson: Moment = (at) => at.toISOString()

const two = (count: number): string => String(Math.trunc(Math.abs(count))).padStart(2, '0')
/** As the person's own clock says it, with how far that is from Greenwich: who reads it tells them the hour, and the day. */
const byTheClock: Moment = (at) => {
  const ahead = -at.getTimezoneOffset()
  const day = [at.getFullYear(), two(at.getMonth() + 1), two(at.getDate())].join('-')
  const hour = [at.getHours(), at.getMinutes(), at.getSeconds()].map(two).join(':')
  return `${day}T${hour}${ahead < 0 ? '-' : '+'}${two(ahead / 60)}:${two(ahead % 60)}`
}

/** Counts what is written of one value. */
class Room {
  private parts = MOST_PARTS
  private letters = MOST_LETTERS

  constructor(readonly moment: Moment = inJson) {}

  readonly takes = (words: string): string => {
    this.parts -= 1
    this.letters -= words.length
    if (this.parts < 0 || this.letters < 0)
      throw new RangeError('it is too much to write out: take a part of it')
    return words
  }
}

const isPlain = (value: unknown): boolean => value === null || typeof value !== 'object'

const wordsOf = (thing: object): string | null =>
  TOLD in thing && typeof thing[TOLD] === 'string' ? thing[TOLD] : null

const nameOf = (fn: unknown): string | null => {
  if (fn instanceof Fn) return Fn.nameOf(fn)
  if (fn instanceof Bound) return Bound.nameOf(fn)
  return typeof fn === 'function' ? fn.name : null
}

/** What is told in one word however much is in it; undefined, it is told by what it holds. */
function wordOf(one: object, { moment }: Room): unknown {
  const words = wordsOf(one)
  if (words !== null) return words
  if (one instanceof Date) return Number.isNaN(one.getTime()) ? null : moment(one)
  if (one instanceof RegExp || one instanceof Maker) return String(one)
  return one instanceof Error ? `${one.name}: ${one.message}` : undefined
}

/** JSON of what may hold itself, a function, a map or a set. */
export function jsonOf(value: unknown, space?: number, room = new Room()): string {
  const over = new Set<unknown>()
  const told = (one: unknown): unknown => {
    if (nameOf(one) !== null) return undefined
    if (isPlain(one)) {
      room.takes(typeof one === 'string' ? one : '')
      return typeof one === 'bigint' ? String(one) : one
    }
    room.takes('')
    if (over.has(one)) return '…'
    const word = wordOf(one as object, room)
    if (word !== undefined) return word
    over.add(one)
    const as =
      one instanceof Map
        ? Object.fromEntries([...one].map(([key, held]) => [textOf(key, room), told(held)]))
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
export function textOf(value: unknown, room = new Room()): string {
  const fn = nameOf(value)
  if (fn !== null) return `function ${fn}`
  if (Array.isArray(value))
    return value
      .map((one: unknown) =>
        one === null || one === undefined ? room.takes('') : textOf(one, room),
      )
      .join()
  if (value instanceof Date || value instanceof RegExp) return String(value)
  if (value instanceof Error) return `${value.name}: ${value.message}`
  return room.takes(
    isPlain(value) ? String(value) : (wordsOf(value as object) ?? jsonOf(value, undefined, room)),
  )
}

/** One of a list, on its line. */
function lineOf(one: unknown, room: Room): string {
  if (isPlain(one)) return textOf(one, room)
  if (one instanceof Date) return Number.isNaN(one.getTime()) ? 'no day' : room.moment(one)
  return wordsOf(one as object) ?? jsonOf(one, undefined, room)
}

/** As it is told in an answer: words as they are, a list a line each, anything else as JSON. */
export function toldOf(value: unknown): string {
  const room = new Room(byTheClock)
  if (typeof value === 'string') return value
  const all = value instanceof Set ? [...value] : value
  if (!Array.isArray(all)) return lineOf(all, room)
  if (all.length === 0) return '[]'
  return all.map((one: unknown) => lineOf(one, room).replaceAll('\n', ' ⏎ ')).join('\n')
}

/** What it counts as where it is reckoned with or compared: a date its time, a thing its words. */
export function plainOf(value: unknown): unknown {
  if (value instanceof Date) return value.getTime()
  return isPlain(value) && nameOf(value) === null ? value : textOf(value)
}

/** As a number, whatever it is, with none of its own ways asked. */
export const numberOf = (value: unknown): number => Number(plainOf(value))
