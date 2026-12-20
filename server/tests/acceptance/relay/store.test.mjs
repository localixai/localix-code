// relay store: the trust logs outlive the relay's process on Postgres (docs/RELAY.md,
// "Configuration"): after a kill and a new start on the same database the log reads the same, its
// devices are admitted and listed, and the next entry follows the old tip. On the memory store a
// restart begins with no log.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LIMIT, useRelay, device, link, machines } from '../lib/relay.mjs'
import { KIND, bookOf, deviceBody, readLog, take, trust } from '../lib/trust.mjs'

const env = useRelay()

test('relay store: a restart keeps every account log on Postgres', LIMIT, async () => {
  const e = await env()
  const { access } = await e.token()
  const machine = device()
  const before = await link(e, access, machine)
  await trust(e, access, device())
  const kept = await readLog(e, access, 0)
  assert.equal(kept.json.seq, 2)
  before.destroy()

  await e.relay.restart()
  const after = await readLog(e, access, 0)
  if (e.relay.store !== 'postgres') {
    assert.deepEqual(after.json, { seq: 0, entries: [] })
    return
  }
  assert.deepEqual(after.json, kept.json)
  const again = await link(e, access, machine)
  assert.ok((await machines(e, access)).json.some((m) => m.device === machine.id))
  const book = bookOf(e, access)
  await take(e, access, book, book.next(KIND.add, deviceBody(book.logId, device())))
  assert.equal((await readLog(e, access, 0)).json.seq, 3)
  again.destroy()
})

test('relay store: GET /v1/ready answers 200 ready with no token while the store answers', LIMIT, async () => {
  const e = await env()
  const res = await fetch(`${e.origin}/v1/ready`)
  assert.equal(res.status, 200)
  assert.equal(await res.text(), 'ready')
})

test('code-server: GET /ready, the one probe, answers 200 ready while both stores answer', LIMIT, async () => {
  const e = await env()
  const res = await fetch(new URL('/ready', e.origin))
  assert.equal(res.status, 200)
  assert.equal(await res.text(), 'ready')
})
