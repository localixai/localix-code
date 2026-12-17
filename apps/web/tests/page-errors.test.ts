/**
 * What the page tells Sentry (TERM-150): only where the build names a project; an event carries
 * nothing that names a person (an address, a home folder, a token, the page's place), and the way
 * in stopping where a person is stuck is told as its kind alone, once each time it stops there,
 * never for a stop that mends itself or a step under way. The release's policy lets the page reach
 * the project's ingest origin exactly when the build names one.
 */
import { expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import type { GateView } from '../src/host/account-gate.ts'
import {
  followStuck,
  ingestOf,
  refusalTeller,
  scrub,
  scrubbed,
  stuckOf,
} from '../src/host/page-errors.ts'

test('only a stop where a person is stuck is told, by its kind', () => {
  expect(stuckOf({ at: 'stopped', why: 'The account did not answer.' })).toBe('stopped')
  expect(stuckOf({ at: 'refused', why: 'Not let in.' })).toBe('refused')
  expect(stuckOf({ at: 'stopped', why: 'Out of reach.', resumes: true })).toBeNull()
  for (const view of [
    { at: 'working' },
    { at: 'checking' },
    { at: 'open' },
    { at: 'enrol', code: null, on: [] },
    { at: 'sign_in', ways: [], refused: null },
  ] as const)
    expect(stuckOf(view)).toBeNull()
})

test('each stop is told once, as the way in comes to it', () => {
  let view: GateView = { at: 'working' }
  const listeners: ((view: GateView) => void)[] = []
  const heard = (next: GateView) => {
    view = next
    for (const listener of listeners) listener(next)
  }
  const told: string[] = []
  followStuck(
    {
      view: () => view,
      subscribe: (listener) => {
        listeners.push(listener)
        return () => undefined
      },
    },
    (kind) => told.push(kind),
  )
  heard({ at: 'refused', why: 'Not let in.' })
  heard({ at: 'refused', why: 'Not let in.' })
  heard({ at: 'working' })
  heard({ at: 'refused', why: 'Not let in.' })
  expect(told).toEqual(['refused', 'refused'])
})

test('a text loses what names a person', () => {
  const said = scrub(
    'ana@example.com could not read /Users/ana/code/app.ts or /home/bo/x with eyJhbGciOiJI.eyJzdWIiOjF9.c2ln',
  )
  expect(said).not.toContain('ana@example.com')
  expect(said).not.toContain('/Users/ana')
  expect(said).not.toContain('/home/bo')
  expect(said).not.toContain('eyJhbGciOiJI')
})

test('an event loses the person, the page’s place and what names a person', () => {
  const event = scrubbed({
    type: undefined,
    message: 'for ana@example.com',
    user: { email: 'ana@example.com' },
    request: { url: 'https://code.localix.ai/?x=1#/machines/m1/chats/c1' },
    exception: { values: [{ type: 'Error', value: 'open /Users/ana/secret' }] },
  })
  expect(event.user).toBeUndefined()
  expect(event.request?.url).toBe('https://code.localix.ai/')
  expect(JSON.stringify(event)).not.toContain('ana')
})

test('the release policy names the ingest origin exactly when the build names a project', () => {
  const env = resolve(import.meta.dir, '../app/.env.production')
  const dsn = existsSync(env)
    ? (/^VITE_SENTRY_DSN=(.*)$/m.exec(readFileSync(env, 'utf8'))?.[1] ?? '')
    : ''
  const policy = readFileSync(resolve(import.meta.dir, '../nginx.conf'), 'utf8')
  const origin = ingestOf(dsn)
  if (origin === null) expect(policy).not.toContain('sentry.io')
  else expect(policy).toContain(` ${origin}`)
})

test('the ingest origin is the project address’s, without its key', () => {
  expect(ingestOf('https://abc123@o42.ingest.de.sentry.io/7')).toBe(
    'https://o42.ingest.de.sentry.io',
  )
  expect(ingestOf('')).toBeNull()
  expect(ingestOf('not an address')).toBeNull()
})

test('a refusal shown to a person is told once for each method and code, by those alone', () => {
  const told: (readonly [string, number])[] = []
  const tell = refusalTeller((method, code) => told.push([method, code]))
  tell('session/new', -32602)
  tell('session/new', -32602)
  tell('session/prompt', -32602)
  tell('session/new', -32603)
  expect(told).toEqual([
    ['session/new', -32602],
    ['session/prompt', -32602],
    ['session/new', -32603],
  ])
})
