/**
 * A page's admission at the relay (localixd `docs/link.md`, "Admission", "A browser"): the
 * ticket it asks for a socket, the relay's challenge, and its proof, the device key's signature
 * over the relay's address, the challenge and the SHA-256 of the bearer the ticket was issued
 * for. Formats only: no HTTP, no socket.
 */
import { base64url, unbase64url } from './bytes.ts'
import { objectOf, parsed, wholeOf } from './json.ts'

/** The subprotocol every socket to the relay asks. */
export const SUBPROTOCOL = 'localix-relay.v2'

/** What a ticket is for: a stream to one machine, or the page's enrolment. */
export type Purpose =
  | { readonly purpose: 'connect'; readonly device: string }
  | { readonly purpose: 'enroll' }

export interface Ticket {
  readonly ticket: string
  readonly expiresIn: number
}

const TICKET_BYTES = 32

/** A ticket of an answer's fields, or null when they are not one: 32 bytes in base64url and a
 *  lifetime in whole seconds. */
export function ticketOf(ticket: unknown, lifetime: unknown): Ticket | null {
  const expiresIn = wholeOf(lifetime)
  const bytes = typeof ticket === 'string' ? unbase64url(ticket) : null
  return typeof ticket === 'string' && bytes?.length === TICKET_BYTES && expiresIn !== null
    ? { ticket, expiresIn }
    : null
}

/** The relay's ticket answer, or null when it is not one. */
export function readTicket(text: string): Ticket | null {
  const fields = objectOf(parsed(text))
  return ticketOf(fields?.['ticket'], fields?.['expires_in'])
}

/** The relay's challenge, 32 bytes, or null. */
export function readChallenge(text: string): Uint8Array | null {
  const challenge = objectOf(parsed(text))?.['challenge']
  const bytes = typeof challenge === 'string' ? unbase64url(challenge) : null
  return bytes?.length === 32 ? bytes : null
}

/** The proof frame: the device's Ed25519 key and its signature. */
export const proofFrame = (key: Uint8Array, signature: Uint8Array): string =>
  JSON.stringify({ proof: { key: base64url(key), sig: base64url(signature) } })

/** The relay's address as a proof names it: as the page was given it, with no last `/`. */
export const relayAddress = (relay: string): string => relay.replace(/\/+$/, '')

/** The socket address for `path` with `ticket`: `ws` for `http`, `wss` for `https`. */
export function socketAddress(relay: string, path: string, ticket: string): string {
  const url = new URL(`${relayAddress(relay)}${path}`)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.searchParams.set('ticket', ticket)
  return url.toString()
}
