// One process per database (AGENTS.md, "One process"): what a server keeps in memory (links,
// streams, tickets, held tokens) is the whole truth only while no other process serves the same
// database, so a second server on it stops at start, saying why, and the first serves on.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { currentStore } from '../lib/postgres.mjs'
import { LIMIT, PATH, startSession } from '../lib/session.mjs'

test('a second server on the same database stops at start and the first serves on', { ...LIMIT, skip: currentStore() !== 'postgres' && 'the memory store is the process\'s own' }, async () => {
  const h = await startSession()
  const second = await h.beside()
  assert.notEqual(second.code, null, 'the second server was still running')
  assert.notEqual(second.code, 0)
  assert.match(second.output, /another code-server serves this database/)
  assert.equal((await fetch(`${h.root}${PATH}/ready`)).status, 200)
})
