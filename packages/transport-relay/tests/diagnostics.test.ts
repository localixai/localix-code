/**
 * Nothing the page reports of a relay's refusal carries a secret (TERM-118 E5.5): what it says is
 * the status and, of the answer's body, only the error's code as `docs/link.md` gives it
 * (`{"error":"<code>"}`). A body that echoes the bearer token, a ticket or anything else is not
 * repeated in an error's message, a connection's end or a log line.
 */
import { afterEach, expect, test } from 'bun:test'

import { RelayError, logPage, ticket } from '../src/browser/relay.ts'

const TOKEN = 'SECRET-TOKEN-7f3a9c'
const TICKET = 'SECRET-TICKET-91be04'
const reach = { relay: 'https://relay.test', token: TOKEN }
const realFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = realFetch
})

/** The relay answers every request with `status` and `body`. */
function answering(status: number, body: string): void {
  globalThis.fetch = Object.assign(() => Promise.resolve(new Response(body, { status })), {
    preconnect: realFetch.preconnect,
  })
}

/** The message of what `call` threw. */
async function refusal(call: () => Promise<unknown>): Promise<RelayError> {
  const thrown = await call().then(
    () => null,
    (error: unknown) => error,
  )
  expect(thrown).toBeInstanceOf(RelayError)
  return thrown as RelayError
}

test("a refusal keeps the error's code from the body, as the relay's contract gives it", async () => {
  answering(400, JSON.stringify({ error: 'bad_signature' }))
  const error = await refusal(() => logPage(reach, 0n))
  expect(error.status).toBe(400)
  expect(error.message).toContain('bad_signature')
})

/** A digest for a ticket that is never given: the refusals come first. */
const HASHES = { sha256: async () => new Uint8Array(32) }

test('a body that echoes the token or a ticket is not repeated anywhere', async () => {
  const echoes = [
    `invalid token Bearer ${TOKEN}`,
    JSON.stringify({ error: `bad token ${TOKEN}` }),
    JSON.stringify({ error: 'unauthorized', token: TOKEN, ticket: TICKET }),
    `<html><body>ticket ${TICKET} expired</body></html>`,
  ]
  for (const body of echoes) {
    answering(401, body)
    const asked = await refusal(() => logPage(reach, 0n))
    const taken = await refusal(() =>
      ticket(HASHES, reach, { purpose: 'connect', machine: 'm' } as never),
    )
    for (const error of [asked, taken]) {
      expect(error.message).not.toContain(TOKEN)
      expect(error.message).not.toContain(TICKET)
      expect(error.status).toBe(401)
    }
  }
})
