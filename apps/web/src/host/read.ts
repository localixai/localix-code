/**
 * Reading a value from outside the page (the shell's answers, a service's JSON): text that parses,
 * an object that is one (not null, not an array), a string, a finite number, a word of a closed
 * list. Anything else is null, never thrown.
 */

export type Obj = Readonly<Record<string, unknown>>

export function parsed(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

export const obj = (value: unknown): Obj | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Obj) : null

export const str = (value: unknown): string | null => (typeof value === 'string' ? value : null)

export const num = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null

export function oneOf<T extends string>(list: readonly T[], value: unknown): T | null {
  return list.find((each) => each === value) ?? null
}
