/**
 * The sign-in's request and the answer read back: PKCE with S256 as `localix-web`, the page's own
 * origin as the redirect, and a code taken only with the state that was sent.
 */
import { createHash } from 'node:crypto'

import { expect, test } from 'bun:test'

import { LOCAL_STACK } from '../src/host/account-config.ts'
import type { Entropy } from '../src/host/sign-in.ts'
import {
  pageAddress,
  carriesAnswer,
  FORGED,
  readReturn,
  startSignIn,
  withoutReturn,
} from '../src/host/sign-in.ts'

let next = 0
const entropy: Entropy = {
  random: (bytes) => Uint8Array.from({ length: bytes }, () => (next += 1) % 256),
  sha256: (data) => Promise.resolve(new Uint8Array(createHash('sha256').update(data).digest())),
}

test('a sign-in asks a code with PKCE S256 back at the page origin', async () => {
  const { pending, address } = await startSignIn(LOCAL_STACK, 'http://127.0.0.1:5312', entropy)
  const url = new URL(address)
  expect(url.origin + url.pathname).toBe('http://localhost:8787/oauth/authorize')
  const p = Object.fromEntries(url.searchParams)
  expect(p['client_id']).toBe('localix-web')
  expect(p['response_type']).toBe('code')
  expect(p['redirect_uri']).toBe('http://127.0.0.1:5312/')
  expect(p['code_challenge_method']).toBe('S256')
  expect(p['state']).toBe(pending.state)
  expect(pending.verifier).toHaveLength(43)
  const challenge = createHash('sha256').update(pending.verifier).digest('base64url')
  expect(p['code_challenge']).toBe(challenge)
  expect(pending.redirect).toBe('http://127.0.0.1:5312/')
})

const at = (query: string) => `http://127.0.0.1:5312/${query}`

test('a page served under a path is answered back at its own folder, as on the platform', async () => {
  expect(pageAddress('http://localhost:8787/code/')).toBe('http://localhost:8787/code')
  expect(pageAddress('http://localhost:8787/code/?machine=m1&project=p1')).toBe(
    'http://localhost:8787/code',
  )
  expect(pageAddress('http://127.0.0.1:5310/?machine=m1')).toBe('http://127.0.0.1:5310')
  const served = pageAddress('http://localhost:8787/code/?machine=m1')
  const { address } = await startSignIn(LOCAL_STACK, served, entropy)
  expect(new URL(address).searchParams.get('redirect_uri')).toBe('http://localhost:8787/code/')
})

test('the answer is a code only for the state sent', () => {
  const pending = { state: 'abc', verifier: 'v', redirect: 'http://127.0.0.1:5312/' }
  expect(readReturn(at('?code=c1&state=abc'), pending)).toEqual({ code: 'c1' })
  expect(readReturn(at('?code=c1&state=other'), pending)).toEqual({ refused: FORGED })
  expect(readReturn(at('?code=c1&state=abc'), null)).toEqual({ refused: FORGED })
  expect(readReturn(at('?code=&state=abc'), pending)).toEqual({ refused: FORGED })
  expect(readReturn(at('?error=access_denied&state=abc'), pending)).toEqual({
    refused: 'access_denied',
  })
  expect(readReturn(at('?error=<b>&state=abc'), pending)).toEqual({ refused: 'error' })
  expect(readReturn(at('?x=1'), pending)).toBeNull()
  expect(withoutReturn(at('?code=c1&state=abc&iss=x&keep=1'))).toBe(at('?keep=1'))
})

test('a way names the upstream; none leaves the choice to the issuer', async () => {
  const plain = new URL((await startSignIn(LOCAL_STACK, 'http://127.0.0.1:5312', entropy)).address)
  expect(plain.searchParams.has('provider')).toBe(false)
  for (const way of LOCAL_STACK.ways) {
    const { address } = await startSignIn(LOCAL_STACK, 'http://127.0.0.1:5312', entropy, { way })
    expect(new URL(address).searchParams.get('provider')).toBe(way)
  }
  expect(LOCAL_STACK.ways).toEqual(['github', 'google'])
})

test('an address carries the issuer’s answer by a code or an error in its query alone', () => {
  expect(carriesAnswer('https://code.test/?code=c1&state=s')).toBe(true)
  expect(carriesAnswer('https://code.test/?state=s&error=access_denied')).toBe(true)
  expect(carriesAnswer('ai.localix.code:/?code=c1')).toBe(true)
  expect(carriesAnswer('https://code.test/?state=s')).toBe(false)
  expect(carriesAnswer('https://code.test/?encode=x')).toBe(false)
  expect(carriesAnswer('https://code.test/#code=c1')).toBe(false)
})
