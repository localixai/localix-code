/**
 * Reading JSON from a peer or a relay: text that parses, an object that is one (not null, not
 * an array), a whole number in JavaScript's safe range. Anything else is null, never thrown.
 */

export type Fields = Record<string, unknown>

export function parsed(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

export const objectOf = (value: unknown): Fields | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Fields) : null

export const wholeOf = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
