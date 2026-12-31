/** The question to the person that goes with an act, which waits for their yes: `{ asks: 'Send it to Anna?' }`. */

type Named = Readonly<Record<string, unknown>>

/**
 * The agent's own words of a question. They keep their lines, told apart by a line separator: a line break ends them, and what is
 * really done comes after it, so that no line of theirs is taken for that.
 */
export const wordsAsked = (said: string): string =>
  said.trim().replaceAll(/\s+/g, (gap) => (/[\n\r\u2028\u2029]/.test(gap) ? '\u2028' : ' '))

const wordsOf = (asks: unknown): string | null => {
  if (asks === undefined) return null
  if (typeof asks !== 'string' || asks.trim() === '')
    throw new Error('`asks` is the question to the person, in words')
  return wordsAsked(asks)
}

/** The question among what goes with an act, and the rest of that. */
export function asksIn(
  given: Named | undefined,
  name: string,
): { readonly asks: string | null; readonly rest: Named } {
  if (given === undefined) return { asks: null, rest: {} }
  if (Array.isArray(given)) throw new Error(`what goes with \`${name}\` is told by name`)
  const { asks, ...rest } = given
  return { asks: wordsOf(asks), rest }
}

/** The question of an act that takes nothing else beside. */
export function asksOf(how: unknown, name: string): string | null {
  if (how === undefined) return null
  if (typeof how === 'object' && how !== null && !Array.isArray(how)) {
    const { asks, rest } = asksIn(how as Named, name)
    if (Object.keys(rest).length === 0) return asks
  }
  throw new Error(`beside what \`${name}\` is of stands only { asks: 'a question to the person' }`)
}
