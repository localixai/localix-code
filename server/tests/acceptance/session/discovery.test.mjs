// docs/SESSION.md, "Signing in": while the issuer's discovery has not been read, `/auth/signin`
// answers 503, and the service still answers its readiness (the store, not the issuer).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { freePort } from '../lib/issuer.mjs'
import { LIMIT, get, startSession } from '../lib/session.mjs'

const h = await startSession({ issuer: `http://127.0.0.1:${await freePort()}`, timing: { upstream: 2 } })

test('while the issuer\'s discovery has not been read, 503', LIMIT, async () => {
  const res = await get(h, '/signin')
  assert.equal(res.status, 503)
  assert.deepEqual(await res.json(), { error: 'unavailable' })
  assert.equal(res.headers.get('set-cookie'), null)
})

test('GET /auth/ready is 200 ready while the store answers', LIMIT, async () => {
  const res = await get(h, '/ready')
  assert.equal(res.status, 200)
  assert.equal(await res.text(), 'ready')
})
