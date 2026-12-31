/** Plain things of a program, and what may be put into them: by no name that leads from a value to what made it. */

/** Names that lead from any value to what made it. */
export const OUT: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype'])

export type Thing = Record<string, unknown>

/** Whether it is a plain thing, the program's or one it was given: all else has nothing in it that a program could list or change. */
export function isThing(value: unknown): value is Thing {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const from: unknown = Object.getPrototypeOf(value)
  return from === Object.prototype || from === null
}

/** What a thing or a list holds, by name; of anything else, nothing. */
export const partsOf = (value: unknown): readonly (readonly [string, unknown])[] =>
  isThing(value) || Array.isArray(value) || typeof value === 'string'
    ? Object.entries(value).filter(([name]) => !OUT.has(name))
    : []

/** Puts all that some hold into a thing of the program's, each as its own and by no name that leads out. */
export function filled(to: unknown, ...from: readonly unknown[]): Thing {
  if (!isThing(to) || Object.isFrozen(to)) throw new TypeError('nothing can be put into that')
  for (const one of from)
    for (const [name, value] of partsOf(one))
      Object.defineProperty(to, name, {
        value,
        writable: true,
        enumerable: true,
        configurable: true,
      })
  return to
}
