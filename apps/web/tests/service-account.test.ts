/**
 * The Web's account through Localix Code's session service, below the gate (the server's
 * `docs/SESSION.md`): where the service answers under the page's base; the sign-in's address,
 * naming the page's own path alone; who is signed in, its picture drawn only from `https://`;
 * the sockets' deadline kept once a minute before it while one is open, one due moment at a time;
 * and nothing of a ticket or its digest kept in the browser's storage or said in its console.
 */
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import { serviceBase } from '../src/host/account-config.ts'
import type { SignedIn, WayHooks } from '../src/host/account-port.ts'
import { serviceWay } from '../src/host/service-account.ts'
import { ownReturn, readSession, signInAddress } from '../src/host/service-session.ts'
import { memoryStore } from './support/issuer.ts'
import { BASE, DEADLINE, fakeService } from './support/session-service.ts'

test('the service answers under the folder the page is served from', () => {
  expect(serviceBase('https://code.localix.ai')).toBe('/auth')
  expect(serviceBase('http://localhost:8787/code')).toBe('/code/auth')
  expect(serviceBase('http://localhost:8787/code/')).toBe('/code/auth')
})

test('a sign-in names its way, asks quietly when told, and comes back to the page’s own path', () => {
  const back = ownReturn('http://localhost:8787/code/?m=ab&signin=failed#x', '/code/')
  expect(back).toBe('/code/?m=ab')
  const address = new URL(signInAddress(BASE, back, { way: 'github' }), 'http://page.test')
  expect(address.pathname).toBe('/code/auth/signin')
  expect(address.searchParams.get('provider')).toBe('github')
  expect(address.searchParams.get('return')).toBe('/code/?m=ab')
  expect(address.searchParams.has('quiet')).toBe(false)
  const quiet = new URL(signInAddress(BASE, back, { quiet: true }), 'http://page.test')
  expect(quiet.searchParams.get('quiet')).toBe('1')
  expect(quiet.searchParams.has('provider')).toBe(false)
})

test('a path the service would refuse is never sent: the page’s folder goes instead', () => {
  expect(ownReturn('http://page.test//evil.example/x', '/code/')).toBe('/code/')
  expect(ownReturn(`http://page.test/${'a'.repeat(2100)}`, '/code/')).toBe('/code/')
})

const signedIn = (picture: unknown) =>
  JSON.stringify({
    signedIn: true,
    account: { issuer: 'https://id.localix.ai', sub: 'person-1' },
    relay: 'https://code.localix.ai/relay',
    client: 'code-web',
    profile: { name: 'Ana', email: null, login: 'ana', picture },
  })

test('who is signed in is read whole; a picture is drawn only from https', () => {
  expect(readSession('{"signedIn":false}')).toEqual({ signedIn: false })
  const read = readSession(signedIn('https://pictures.example/a.png'))
  expect(read).toEqual({
    signedIn: true,
    issuer: 'https://id.localix.ai',
    sub: 'person-1',
    relay: 'https://code.localix.ai/relay',
    client: 'code-web',
    profile: { name: 'Ana', email: null, login: 'ana', picture: 'https://pictures.example/a.png' },
  })
  for (const picture of ['http://pictures.example/a.png', 'javascript:alert(1)', 'data:x'])
    expect(readSession(signedIn(picture))).toMatchObject({ profile: { picture: null } })
  expect(readSession('not json')).toBeNull()
})

/** A signed-in way over a fake service whose clock and one timer the test drives. */
async function signed() {
  const service = fakeService(() => Promise.resolve([]))
  service.signedIn = true
  const clock = { now: 0, due: null as { at: number; run: () => void } | null }
  const heard: string[] = []
  const hooks: WayHooks = {
    refreshed: () => heard.push('refreshed'),
    signedOut: (refused) => heard.push(refused ? 'ended' : 'signed out'),
  }
  const way = serviceWay({
    fetch: service.fetch,
    base: BASE,
    ways: ['github'],
    here: () => 'http://page.test/code/',
    home: '/code/',
    now: () => clock.now,
    at: (at, run) => {
      const due = { at, run }
      clock.due = due
      return () => {
        if (clock.due === due) clock.due = null
      }
    },
    device: () => Promise.resolve('d'.repeat(32)),
    hooks,
  })
  const session = (await way.returned('http://page.test/code/')) as SignedIn
  const ticket = async () => {
    const reach = session.reach()
    if (!('account' in reach)) throw new Error('the page held a token')
    return reach.account.ticket({ purpose: 'connect', device: 'a'.repeat(32) })
  }
  const fire = async () => {
    const due = clock.due
    clock.due = null
    due?.run()
    await new Promise((done) => setTimeout(done, 0))
  }
  return { service, clock, heard, way, session, ticket, fire }
}

const keeps = (s: Awaited<ReturnType<typeof signed>>) =>
  s.service.asked.filter((one) => one.path === '/keep')

test('a socket open, the deadline is kept once, a minute before it; then again before the next', async () => {
  const s = await signed()
  await s.ticket()
  expect(s.clock.due?.at).toBe(DEADLINE * 1000 - 60_000)
  const release = s.session.opened()
  await s.fire()
  expect(keeps(s)).toHaveLength(1)
  expect(keeps(s)[0]?.init.body).toBe(JSON.stringify({ device: 'd'.repeat(32) }))
  // The keep told a later deadline: one due moment for it, and nothing else waits.
  expect(s.clock.due?.at).toBe((DEADLINE + 600) * 1000 - 60_000)
  release()
  await s.fire()
  // No socket open at that moment: nothing is asked, and nothing more is due.
  expect(keeps(s)).toHaveLength(1)
  expect(s.clock.due).toBeNull()
})

test('a socket that ends past its due moment says so, so a connection goes again', async () => {
  const s = await signed()
  await s.ticket()
  const release = s.session.opened()
  s.service.reachable = false
  await s.fire()
  s.clock.now = DEADLINE * 1000
  release()
  expect(s.heard).toEqual(['refreshed'])
})

test('a keep answered 401 ends the session in the page, said so', async () => {
  const s = await signed()
  await s.ticket()
  s.session.opened()
  s.service.signedIn = false
  await s.fire()
  expect(s.heard).toEqual(['ended'])
  expect(s.way.profile()).toBeNull()
  expect(s.clock.due).toBeNull()
})

test('a log or a ticket answered 401 ends the session; one out of reach keeps it', async () => {
  const s = await signed()
  s.service.next.set('/ticket', [{ status: 503, body: { error: 'unavailable' } }])
  await s.ticket().catch(() => undefined)
  expect(s.heard).toEqual([])
  expect(s.way.profile()).not.toBeNull()
  s.service.signedIn = false
  await s.ticket().catch(() => undefined)
  expect(s.heard).toEqual(['ended'])
})

let stored: ReturnType<typeof memoryStore>[] = []
let said: ReturnType<typeof spyOn>[] = []

beforeEach(() => {
  stored = [memoryStore(), memoryStore()]
  Object.assign(globalThis, { localStorage: stored[0], sessionStorage: stored[1] })
  said = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => spyOn(console, level))
})

afterEach(() => {
  for (const spy of said) spy.mockRestore()
  Reflect.deleteProperty(globalThis, 'localStorage')
  Reflect.deleteProperty(globalThis, 'sessionStorage')
})

test('nothing of a session, a ticket or its digest is kept or said by the page', async () => {
  const s = await signed()
  await s.ticket()
  s.session.opened()
  await s.fire()
  await s.session.computers()
  await s.session.signOut()
  for (const store of stored) expect([...store.items.keys()]).toEqual([])
  for (const spy of said) expect(spy).not.toHaveBeenCalled()
})

/** Who is signed in, with the relay at `relay`. */
const relayAt = (relay: string) =>
  readSession(signedIn(null).replace('https://code.localix.ai/relay', relay))

test('a relay over plain http is taken on this computer alone', () => {
  for (const relay of [
    'http://localhost:8787/relay',
    'http://127.0.0.1:8787/relay',
    'http://[::1]:8787/relay',
    'https://relay.example/relay',
  ])
    expect(relayAt(relay)).toMatchObject({ relay })
  for (const relay of [
    'http://relay.example/relay',
    'http://localhost.example/relay',
    'http://10.0.0.2/relay',
    'ws://localhost/relay',
  ])
    expect(relayAt(relay)).toBeNull()
})

test('an authentication close always triggers refreshed even before the local deadline due time', async () => {
  const s = await signed()
  await s.ticket()
  const close = s.session.opened()
  // Even with local clock behind server deadline, an explicit 'auth' close triggers recovery.
  close('auth')
  expect(s.heard).toEqual(['refreshed'])
  // A quiet teardown close never triggers recovery even past the deadline.
  const quietClose = s.session.opened()
  s.clock.now = 1_900_000_000_000
  quietClose('quiet')
  expect(s.heard).toEqual(['refreshed'])
})
