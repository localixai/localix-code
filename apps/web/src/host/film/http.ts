/**
 * What a film's doors say of it in HTTP's words (TERM-174): the bytes a player's range names, a
 * request read from its text, the head of an answer. A player asks one file: GET and HEAD, one range.
 */
/** The bytes a request asks for, from `from` up to but not with `to`. */
export interface Span {
  readonly from: number
  readonly to: number
  readonly part: boolean
}

/** The span a `Range` header names in a file of `size` bytes: the whole file without one, null for
 *  one that is past its end. A header that does not read is as none, as HTTP has it. */
export function spanOf(range: string | null, size: number): Span | null {
  const all = { from: 0, to: size, part: false }
  const asked = /^bytes=(\d*)-(\d*)$/.exec(range?.trim() ?? '')
  if (asked === null) return all
  const [, first = '', last = ''] = asked
  if (first === '' && last === '') return all
  // `-500`: the last 500 bytes.
  const from = first === '' ? Math.max(0, size - Number(last)) : Number(first)
  const to = first === '' || last === '' ? size : Math.min(size, Number(last) + 1)
  return from >= size || to <= from ? null : { from, to, part: true }
}

export interface Asked {
  readonly method: string
  readonly name: string
  readonly range: string | null
}

/** A request's first line and its range, from its head. */
export function askedOf(head: string): Asked | null {
  const [first = '', ...lines] = head.split('\r\n')
  const [method, target, version] = first.split(' ')
  if (method === undefined || target === undefined || !version?.startsWith('HTTP/1.')) return null
  const range = lines.find((line) => /^range:/i.test(line))
  return { method, name: target.slice(1), range: range?.slice(range.indexOf(':') + 1) ?? null }
}

const encoder = new TextEncoder()
export const head = (status: string, lines: readonly string[]): Uint8Array =>
  encoder.encode([`HTTP/1.1 ${status}`, ...lines, 'Cache-Control: no-store', '', ''].join('\r\n'))
export const nothing = (status: string, ...lines: string[]): Uint8Array =>
  head(status, [...lines, 'Content-Length: 0'])

/** The fields that say what `span` of a file of `size` bytes is. */
export const fieldsOf = (type: string, span: Span, size: number): readonly string[] => [
  `Content-Type: ${type}`,
  `Content-Length: ${span.to - span.from}`,
  'Accept-Ranges: bytes',
  'X-Content-Type-Options: nosniff',
  ...(span.part ? [`Content-Range: bytes ${span.from}-${span.to - 1}/${size}`] : []),
]

/** A name nobody can guess: whoever can reach the address finds a film only by it. */
export const secret = (): string =>
  [...crypto.getRandomValues(new Uint8Array(24))]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
