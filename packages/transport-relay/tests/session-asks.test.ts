/**
 * What a page asks of its relay through Localix Code's session service (`server/docs/SESSION.md`,
 * "What the page asks"): the trust log and a ticket, same-origin, the cookie carried and never a
 * token; a POST marked as the page's own; the proof's digest taken from the answer; and every
 * refusal read as its code alone, bounded, with nothing of a body said.
 */
import { expect, test } from 'bun:test'

import { RelayError } from '../src/browser/relay.ts'
import { sessionAsks } from '../src/browser/session-asks.ts'
import { base64url } from '../src/protocol/bytes.ts'

const TICKET = base64url(new Uint8Array(32).fill(7))
const DIGEST = new Uint8Array(32).fill(9)

interface Asked {
  readonly url: string
  readonly init: RequestInit
}

/** A session service answering each request by `answer`, keeping what it was asked. */
function service(answer: (asked: Asked) => Response) {
  const asked: Asked[] = []
  const reply = async (url: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const one = {
      url: typeof url === 'string' ? url : url instanceof URL ? url.href : url.url,
      init,
    }
    asked.push(one)
    return answer(one)
  }
  return { asked, asks: sessionAsks({ fetch: reply as typeof fetch, base: '/code/auth' }) }
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

test('a ticket is asked as the page’s own POST, and brings the digest the proof is signed over', async () => {
  const { asked, asks } = service(() =>
    json({
      ticket: TICKET,
      tokenDigest: base64url(DIGEST),
      expiresIn: 30,
      deadline: 1_800_000_000,
    }),
  )
  const given = await asks.ticket({ purpose: 'connect', device: 'ab'.repeat(16) })
  expect(given.ticket).toEqual({ ticket: TICKET, expiresIn: 30 })
  expect([...given.tokenHash]).toEqual([...DIGEST])
  const [one] = asked
  expect(one?.url).toBe('/code/auth/ticket')
  expect(one?.init.method).toBe('POST')
  expect(one?.init.credentials).toBe('same-origin')
  const headers = new Headers(one?.init.headers)
  expect(headers.get('x-localix-code')).toBe('1')
  expect(headers.get('authorization')).toBeNull()
  expect(one?.init.body).toBe(JSON.stringify({ purpose: 'connect', device: 'ab'.repeat(16) }))
})

test('the log is read by a GET that carries the cookie and no mark of a change', async () => {
  const { asked, asks } = service(() => new Response('{"entries":[]}', { status: 200 }))
  expect(await asks.log(12n)).toBe('{"entries":[]}')
  const [one] = asked
  expect(one?.url).toBe('/code/auth/log?after=12')
  expect(one?.init.method ?? 'GET').toBe('GET')
  expect(one?.init.credentials).toBe('same-origin')
  expect(new Headers(one?.init.headers).get('x-localix-code')).toBeNull()
})

test('a refusal is its status and its code alone: nothing of a body is said', async () => {
  const signedOut = service(() => json({ error: 'signed_out', secret: 'tok_abc' }, 401))
  const refused = await signedOut.asks.log(0n).catch((error: unknown) => error)
  expect(refused).toBeInstanceOf(RelayError)
  expect((refused as RelayError).status).toBe(401)
  expect((refused as RelayError).message).toContain('signed_out')
  expect((refused as RelayError).message).not.toContain('tok_abc')
  const untrusted = service(() => json({ error: 'untrusted' }, 403))
  const not = await untrusted.asks.ticket({ purpose: 'enroll' }).catch((error: unknown) => error)
  expect((not as RelayError).status).toBe(403)
})

test('an answer that is not a ticket with a digest is refused, whatever its status says', async () => {
  const cases: readonly unknown[] = [
    { ticket: TICKET, expiresIn: 30 },
    { ticket: TICKET, tokenDigest: 'short', expiresIn: 30 },
    { ticket: 'not-a-ticket', tokenDigest: base64url(DIGEST), expiresIn: 30 },
    { ticket: TICKET, tokenDigest: base64url(DIGEST) },
    'a string',
  ]
  for (const body of cases) {
    const { asks } = service(() => json(body))
    const error = await asks.ticket({ purpose: 'enroll' }).catch((thrown: unknown) => thrown)
    expect(error).toBeInstanceOf(RelayError)
  }
})

test('an answer past its bound is not read', async () => {
  const { asks } = service(() => new Response('x'.repeat(5 * 1024 * 1024), { status: 200 }))
  const error = await asks.log(0n).catch((thrown: unknown) => thrown)
  expect(error).toBeInstanceOf(RelayError)
})

test('a refusal of the computers is read as the relay’s, its status kept', async () => {
  const refused = service(() => json({ error: 'relay' }, 502))
  const error = await refused.asks.computers().catch((thrown: unknown) => thrown)
  expect((error as RelayError).status).toBe(502)
})

test('keep names the page’s device in a POST of its own and answers the new deadline', async () => {
  const { asked, asks } = service(() => json({ deadline: 1_800_000_600 }))
  expect(await asks.keep('cd'.repeat(16))).toBe(1_800_000_600)
  const [one] = asked
  expect(one?.url).toBe('/code/auth/keep')
  expect(one?.init.method).toBe('POST')
  expect(new Headers(one?.init.headers).get('x-localix-code')).toBe('1')
  expect(one?.init.body).toBe(JSON.stringify({ device: 'cd'.repeat(16) }))
  for (const body of [{}, { deadline: 'soon' }, { deadline: -1 }, { deadline: 1.5 }, []]) {
    const bad = service(() => json(body))
    expect(await bad.asks.keep('cd'.repeat(16)).catch((e: unknown) => e)).toBeInstanceOf(RelayError)
  }
  const ended = service(() => json({ error: 'signed_out' }, 401))
  const error = await ended.asks.keep('cd'.repeat(16)).catch((thrown: unknown) => thrown)
  expect((error as RelayError).status).toBe(401)
})

test('each ticket’s deadline is told, so the page knows when to keep its sockets', async () => {
  const told: number[] = []
  const reply = (() =>
    Promise.resolve(
      json({
        ticket: TICKET,
        tokenDigest: base64url(DIGEST),
        expiresIn: 30,
        deadline: 1_800_000_000,
      }),
    )) as unknown as typeof fetch
  const asks = sessionAsks({ fetch: reply, base: '/auth', told: (at) => told.push(at) })
  await asks.ticket({ purpose: 'enroll' })
  expect(told).toEqual([1_800_000_000])
})

test('a ticket answer without its deadline is no ticket', async () => {
  const { asks } = service(() =>
    json({ ticket: TICKET, tokenDigest: base64url(DIGEST), expiresIn: 30 }),
  )
  expect(await asks.ticket({ purpose: 'enroll' }).catch((e: unknown) => e)).toBeInstanceOf(
    RelayError,
  )
})

test('who is signed in is a GET read as text; sign-out is a POST of the page’s own', async () => {
  const { asked, asks } = service((one) =>
    one.url.endsWith('/signout') ? new Response(null, { status: 204 }) : json({ signedIn: false }),
  )
  expect(await asks.session()).toBe('{"signedIn":false}')
  await asks.signOut()
  expect(asked.map((one) => one.url)).toEqual(['/code/auth/session', '/code/auth/signout'])
  expect(asked[1]?.init.method).toBe('POST')
  expect(new Headers(asked[1]?.init.headers).get('x-localix-code')).toBe('1')
  const refused = service(() => json({ error: 'cross_site' }, 403))
  expect(await refused.asks.signOut().catch((e: unknown) => e)).toBeInstanceOf(RelayError)
})

test('the account’s computers are asked as a plain GET, their text passed as it came', async () => {
  const { asked, asks } = service(() => json([]))
  expect(await asks.computers()).toBe('[]')
  const [one] = asked
  expect(one?.url).toBe('/code/auth/computers')
  expect(one?.init.method ?? 'GET').toBe('GET')
  expect(one?.init.credentials).toBe('same-origin')
})

/** An answer naming the list's revision. */
const revision = (status: number, body: string | null): Response =>
  new Response(body, { status, headers: { revision: '00ff00ff00ff00ff' } })

test('the computers are watched: read with their revision, then held at it until they change', async () => {
  const read = service(() => revision(200, '[]'))
  const cancel = new AbortController()
  expect(await read.asks.seen(null, cancel.signal)).toEqual({
    text: '[]',
    revision: '00ff00ff00ff00ff',
  })
  expect(read.asked[0]?.url).toBe('/code/auth/computers')
  expect(read.asked[0]?.init.signal).toBeDefined()
  expect(read.asked[0]?.init.credentials).toBe('same-origin')
  const aborted = new AbortController()
  aborted.abort()
  const cancelled = service(() => revision(200, '[]'))
  await cancelled.asks.seen(null, aborted.signal)
  expect(cancelled.asked[0]?.init.signal?.aborted).toBe(true)
  const held = service(() => revision(304, null))
  expect(await held.asks.seen('00ff00ff00ff00ff', cancel.signal)).toEqual({
    text: null,
    revision: '00ff00ff00ff00ff',
  })
  expect(held.asked[0]?.url).toBe('/code/auth/computers?wait=00ff00ff00ff00ff')
  // An old relay names no revision: the list, which cannot be held.
  const old = service(() => json([]))
  expect(await old.asks.seen(null, cancel.signal)).toEqual({ text: '[]', revision: null })
  const busy = service(() => json({ error: 'too_many' }, 429))
  const error = await busy.asks.seen('ab', cancel.signal).catch((thrown: unknown) => thrown)
  expect(error).toBeInstanceOf(RelayError)
  expect((error as RelayError).status).toBe(429)
})

test('a computer is taken off the list as the page’s own DELETE; one on its link is refused', async () => {
  const device = 'ab'.repeat(16)
  const gone = service(() => new Response(null, { status: 204 }))
  expect(await gone.asks.forget(device)).toBe('removed')
  const [one] = gone.asked
  expect(one?.url).toBe(`/code/auth/computers/${device}`)
  expect(one?.init.method).toBe('DELETE')
  const headers = one?.init.headers as Record<string, string> | undefined
  expect(headers?.['x-localix-code']).toBe('1')
  const linked = service(() => json({ error: 'linked' }, 409))
  expect(await linked.asks.forget(device)).toBe('linked')
  const down = service(() => json({ error: 'relay' }, 502))
  expect(down.asks.forget(device)).rejects.toBeInstanceOf(RelayError)
})
