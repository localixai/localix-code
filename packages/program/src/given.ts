/**
 * What a program is given that is none of its own: a method of a value, taken with that value (`Bound`), a name of the
 * language's that makes things and holds others (`Math`, `Map`, `JSON`: a `Maker`), and a thing that is elsewhere and told a part at a time (`Live`).
 * Each has what is listed for it and nothing more. What they are made of stands in fields no program can name, copy or list, and none of them is ever changed: they are shared
 * by every program there is.
 */
import type { Run, Step } from './run.ts'
import { table } from './table.ts'

/** By this a thing that is given says how it is told, where all it holds would be too much. */
export const TOLD = Symbol('told')

export type Method = (args: readonly unknown[], run: Run) => Step<unknown>

export class Bound {
  readonly #name: string
  readonly #call: Method

  constructor(name: string, call: Method) {
    this.#name = name
    this.#call = call
    Object.freeze(this)
  }

  static nameOf(bound: Bound): string {
    return bound.#name
  }

  static called(bound: Bound, args: readonly unknown[], run: Run): Step<unknown> {
    return bound.#call(args, run)
  }
}

export interface Makes {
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
  readonly #name: string
  readonly #makes: Makes

  constructor(name: string, makes: Makes) {
    this.#name = name
    this.#makes = Object.freeze({ ...makes, holds: table(makes.holds ?? {}) })
    Object.freeze(this)
  }

  static nameOf(maker: Maker): string {
    return maker.#name
  }

  static makesOf(maker: Maker): Makes {
    return maker.#makes
  }

  toString(): string {
    return `[${this.#name}]`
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
  readonly #reach: Reach

  constructor(reach: Reach) {
    this.#reach = reach
    Object.freeze(this)
  }

  static reachOf(live: Live): Reach {
    return live.#reach
  }

  get [TOLD](): string {
    return this.#reach.told
  }
}
