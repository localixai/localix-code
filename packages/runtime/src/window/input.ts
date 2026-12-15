/**
 * What an agent gives the `window` tool, read the one way every host reads it: a text field (none
 * when blank), a line (1 and up), what it types as a terminal reads it (a line break is Enter, at
 * most `MOST_INPUT` bytes at once), and how long a call waits for a terminal's output.
 */

type Input = Readonly<Record<string, unknown>>

/** A text field; null when it is absent or blank. */
export const textOf = (input: Input, key: string): string | null => {
  const value = input[key]
  return typeof value === 'string' && value.trim() !== '' ? value : null
}

/** The line asked for, 1 and up; null when none is. */
export const lineOf = (input: Input): number | null => {
  const value = input['line']
  return typeof value === 'number' && value >= 1 ? Math.floor(value) : null
}

/** What an agent types, as a terminal reads it: a line break is Enter. */
export const typed = (input: string): string => input.replace(/\r?\n/g, '\r')

/** The most an agent may type at once, as the app allows. */
export const MOST_INPUT = 4096

/** The longest a call waits when it names no wait, and the longest it may ask. */
const SETTLE_MS = 1500
const MOST_WAIT_MS = 30_000

/** How long a call waits: what it asked, within the limit, else the settle. */
export function waitOf(input: Input): number {
  const asked = input['yield_ms']
  return typeof asked === 'number' && asked >= 100 ? Math.min(asked, MOST_WAIT_MS) : SETTLE_MS
}
