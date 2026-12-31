/**
 * What the parts of a run share: how one goes on (`Step`), what a statement may come to, a function of the program's, and what
 * ends a program whatever it would catch.
 */
import type { AnyNode, FunctionNode, Statement } from './tree.ts'
import type { Scope } from './scope.ts'

/** A part of a run. It stops at each thing that takes time, and goes on with what that came to. */
export type Step<T> = Generator<Promise<unknown>, T, unknown>

/** A function's end, with what it answers. */
export class Returned {
  constructor(readonly value: unknown) {}
}
export const BREAK = Symbol('break')
export const CONTINUE = Symbol('continue')
/** How a statement ended, where the next is not to follow it. */
export type Signal = Returned | typeof BREAK | typeof CONTINUE | undefined

/** A function the program has written. */
export class Fn {
  constructor(
    readonly node: FunctionNode,
    readonly scope: Scope,
    readonly name: string,
  ) {}
}

/** What the program threw itself, where that is no error. */
export class Thrown extends Error {
  constructor(readonly value: unknown) {
    super('thrown')
  }
}

/** The end of a program that it cannot catch: the person's word, its time. */
export class Stop extends Error {}

/** What a given function answers where what it was asked for has not come: a no, for who reads the answer. A program that goes on
 *  without a look at it is ended there with why, since what follows was meant for when it had. */
export class Unmet {
  constructor(readonly why: string) {}
}

/** One run, as its parts reach the others. */
export interface Run {
  readonly value: (node: AnyNode, scope: Scope) => Step<unknown>
  /** What stands alone in its line, and nobody reads: a call there that has come to nothing ends the program. */
  readonly alone: (node: AnyNode, scope: Scope) => Step<unknown>
  readonly deeds: (body: readonly Statement[], scope: Scope) => Step<Signal>
  readonly deed: (node: Statement, scope: Scope) => Step<Signal>
  readonly call: (fn: unknown, args: readonly unknown[], called: string) => Step<unknown>
  /** Counts a turn of a loop or a call; a promise, where the run is to let others have a turn. */
  readonly spend: () => Promise<unknown> | null
  /** What a statement has come to, which is the program's answer where it is the last and no loop and no function goes round it. */
  readonly comes: (value: unknown) => void
  /** What it is at, for the words of what goes wrong. */
  at: (node: AnyNode) => void
}
