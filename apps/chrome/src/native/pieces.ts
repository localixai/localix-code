/**
 * The messages localixd and this extension say to each other over Chrome's native messaging
 * (localixd's `localixd_transport::native`, docs/protocol.md "A browser on this machine"). The
 * first from localixd is a hello: the person's home and its version. Every message after it, either
 * way, is a piece of an ACP line, `{ text, more }`: Chrome takes at most 1 MiB in one message from
 * its host and a line may be far longer, so a line goes as pieces of at most `PIECE_BYTES` of
 * UTF-8, cut on a character's edge, the last with `more: false`. No I/O here: `port.ts` carries them.
 */

/** The most text one piece holds, as localixd cuts them: escaped six times over it fits 1 MiB. */
const PIECE_BYTES = 128 * 1024

/** The longest line either side takes (localixd's bound on a client's line). */
const LINE_BYTES = 32 * 1024 * 1024

export interface Piece {
  readonly text: string
  readonly more: boolean
}

export interface Hello {
  /** The person's home on this machine. */
  readonly home: string
  /** The folder the browser's chats are made in, one folder each: all it may reach. */
  readonly chats: string
  /** The localixd that answered. */
  readonly version: string
}

const encoder = new TextEncoder()

/** `line` as pieces of at most `most` bytes each (never below 4, the longest character). */
export function piecesOf(line: string, most: number = PIECE_BYTES): readonly Piece[] {
  const pieces: Piece[] = []
  let text = ''
  let size = 0
  for (const character of line) {
    const width = encoder.encode(character).length
    if (size + width > most) {
      pieces.push({ text, more: true })
      text = ''
      size = 0
    }
    text += character
    size += width
  }
  pieces.push({ text, more: false })
  return pieces
}

/**
 * Joins pieces into lines: each piece in turn, the whole line once its last arrives, else null.
 * Throws when a line grows past `most` bytes, which ends the connection.
 */
export function joiner(most: number = LINE_BYTES): (piece: Piece) => string | null {
  let parts: string[] = []
  let size = 0
  return (piece) => {
    size += encoder.encode(piece.text).length
    if (size > most) throw new Error(`a line from localixd past ${most} bytes`)
    parts.push(piece.text)
    if (piece.more) return null
    const line = parts.join('')
    parts = []
    size = 0
    return line
  }
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** A piece, or null when the message is none: no other key, a string and a boolean. */
export function readPiece(message: unknown): Piece | null {
  if (!isRecord(message) || Object.keys(message).length !== 2) return null
  const { text, more } = message
  return typeof text === 'string' && typeof more === 'boolean' ? { text, more } : null
}

/** A path the hello names: a string with something in it. */
const named = (text: unknown): text is string => typeof text === 'string' && text !== ''

/** The hello, or null when the message is none. */
export function readHello(message: unknown): Hello | null {
  if (!isRecord(message) || !isRecord(message['hello'])) return null
  const { home, chats, version } = message['hello']
  if (!named(home) || !named(chats) || typeof version !== 'string') return null
  return { home, chats, version }
}
