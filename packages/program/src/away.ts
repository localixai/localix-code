/** Values that are elsewhere, asked for before anything is done with them, though the program has not called them: `if (note.isPinned)`. */
import { Live } from './given.ts'
import type { Step } from './run.ts'
import type { Thing } from './things.ts'
import { isThing, partsOf } from './things.ts'

/** Whether it is a value that is elsewhere, and is to be asked for before anything is done with it. */
export const isAway = (value: unknown): value is Live =>
  value instanceof Live && Live.reachOf(value).isValue === true

/** What a value is, asked for where it is elsewhere. */
export function* asked(value: unknown): Step<unknown> {
  return isAway(value) ? yield Promise.resolve(Live.reachOf(value).call?.()) : value
}

/** So deep a thing that a function is told is looked into: `{ of: [{ name: note.name }] }`. */
const DEEP = 4

/** Whether it is one, or a thing or a list of the program's that has one in it. */
export function hasAway(value: unknown, deep = 0): boolean {
  if (isAway(value)) return true
  if (deep === DEEP) return false
  if (Array.isArray(value)) return value.some((one) => hasAway(one, deep + 1))
  return isThing(value) && Object.values(value).some((one) => hasAway(one, deep + 1))
}

/** The same with what it has in it. */
export function* askedIn(value: unknown, deep = 0): Step<unknown> {
  if (isAway(value) || !hasAway(value, deep)) return yield* asked(value)
  if (Array.isArray(value)) {
    const all: unknown[] = []
    for (const one of value) all.push(yield* askedIn(one, deep + 1))
    return all
  }
  const told: Thing = {}
  for (const [name, one] of partsOf(value)) told[name] = yield* askedIn(one, deep + 1)
  return told
}
