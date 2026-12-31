/**
 * What a program is given that is none of its own: a method of a value, taken with that value (`Bound`), a name of the
 * language's that makes things and holds others (`Math`, `Map`, `JSON`: a `Maker`), and a thing that is elsewhere and told a part at a time (`Live`).
 * Each has what is listed for it and nothing more: no way leads from them to the functions they are made of, and by those out of the run.
 */
import type { Run, Step } from './run.ts'

/** By this a thing that is given says how it is told, where all it holds would be too much. */
export const TOLD = Symbol('told')

export type Method = (args: readonly unknown[], run: Run) => Step<unknown>

export class Bound {
  constructor(
    readonly name: string,
    readonly call: Method,
  ) {}
}

interface Makes {
  /** `Number('4')`. */
  readonly call?: (...args: readonly never[]) => unknown
  /** `new Map(…)`. */
  readonly make?: (...args: readonly never[]) => unknown
  /** What is one of them (`instanceof`). */
  readonly is?: (value: unknown) => boolean
  /** What it holds: `Math.PI`, `Object.keys`. */
  readonly holds?: Readonly<Record<string, unknown>>
}

export class Maker {
  constructor(
    readonly name: string,
    readonly makes: Makes,
  ) {}

  toString(): string {
    return `[${this.name}]`
  }
}

/** What a thing that is elsewhere is reached by: an object of another program's, of which nobody holds a copy. */
export interface Reach {
  /** As it is told in an answer. */
  readonly told: string
  /** What it has by a name, or a promise of that; undefined, nothing. `isValue`: the name was not written out but come to, as in
   *  `folders['Home']`. */
  readonly part: (name: string, isValue: boolean) => unknown
  /** Why it has nothing by that name. */
  readonly lacks: (name: string) => string
  readonly call?: (...args: readonly unknown[]) => unknown
  /** Puts a value where the name stands. */
  readonly put?: (name: string, value: unknown) => unknown
  /** All it is of, where it is several things: it is gone through as a list then. */
  readonly each?: () => Promise<readonly unknown[]>
  /** It is what a thing is told by, a name or a day, and nothing to go on from: `call` asks for it, and so does whatever is done with it, though
   *  the program has not called it. */
  readonly isValue?: boolean
}

export class Live {
  constructor(readonly reach: Reach) {}

  get [TOLD](): string {
    return this.reach.told
  }
}
