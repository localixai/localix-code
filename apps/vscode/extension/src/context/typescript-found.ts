/**
 * What TypeScript's server answers of a file, read at the edge: its problems with their places, or
 * null for an answer that is none.
 */
import type { Decoder } from '@localix-code/contracts'
import { array, fields, number, string } from '@localix-code/contracts'

/** The languages that server answers for. */
export const TYPESCRIPT: ReadonlySet<string> = new Set([
  'typescript',
  'typescriptreact',
  'javascript',
  'javascriptreact',
])

/** How that support names itself on what it finds. */
export const TYPESCRIPT_SOURCE = 'ts'

/** A field a server may leave out: what it is then. */
const given =
  <T>(read: Decoder<T>, none: T): Decoder<T> =>
  (input) =>
    input === undefined || input === null ? none : read(input)

const place = fields({ line: number, offset: number })
const answered = fields({
  body: array(
    fields({
      start: place,
      text: string,
      code: given(number, 0),
      category: given(string, 'error'),
    }),
  ),
})

/** One problem as the server says it, its places counted from 1. */
export interface Found {
  readonly line: number
  readonly column: number
  readonly message: string
  /** 0 when it gave none. */
  readonly code: number
  /** `error`, `warning`, `suggestion`. */
  readonly category: string
}

/** The problems in a server's answer; null when it is none. */
export function foundIn(answer: unknown): readonly Found[] | null {
  const read = answered(answer)
  if (read === null) return null
  return read.body.map(({ start, text, code, category }) => ({
    line: start.line,
    column: start.offset,
    message: text,
    code,
    category,
  }))
}
