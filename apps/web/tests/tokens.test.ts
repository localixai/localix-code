/**
 * The token endpoint's answers read at the edge, an access token's subject and end, and the
 * moment a token is refreshed.
 */
import { expect, test } from 'bun:test'

import { claimsOf, readTokenAnswer, refreshAt } from '../src/host/tokens.ts'
import { jwt } from './support/issuer.ts'

test('a token answer is read, or refused by its code, or unreadable', () => {
  const ok = JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_in: 600 })
  expect(readTokenAnswer(200, ok)).toEqual({
    tokens: { access: 'a', refresh: 'r', expiresIn: 600 },
  })
  const kept = JSON.stringify({ access_token: 'a', expires_in: 60 })
  expect(readTokenAnswer(200, kept)).toEqual({
    tokens: { access: 'a', refresh: null, expiresIn: 60 },
  })
  expect(readTokenAnswer(400, '{"error":"invalid_grant"}')).toEqual({ refused: 'invalid_grant' })
  for (const [status, text] of [
    [200, '{"access_token":"a","expires_in":"600"}'],
    [200, '{"access_token":"","expires_in":600}'],
    [200, 'not json'],
    [503, ''],
    [400, '{"error":"<script>"}'],
  ] as const)
    expect(readTokenAnswer(status, text)).toBeNull()
})

test('an access token says whose it is and when it ends', () => {
  expect(claimsOf(jwt({ sub: 'u1', exp: 1000, aud: 'x' }))).toEqual({ sub: 'u1', exp: 1000 })
  expect(claimsOf(jwt({ exp: 1000 }))).toBeNull()
  expect(claimsOf('nope')).toBeNull()
  expect(claimsOf('a.%%%.b')).toBeNull()
})

test('a token is refreshed a minute before its end, or at four fifths of a short life', () => {
  expect(refreshAt(0, 600)).toBe(540_000)
  expect(refreshAt(1000, 30)).toBe(25_000)
})
