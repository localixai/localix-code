/**
 * An address of the loopback in a window onto a computer elsewhere (TERM-165): the page opens
 * through that computer's port, the address staying as it was pressed; the port is listened for
 * while a page is on it and no longer; what the browser and the computer say to each other goes
 * both ways, waiting for the window's connection when it is being made; and why nothing came is
 * said by the computer's name. Back to an address whose port was let go takes the port again, once;
 * what a page says at this device's number (a pick, a new window) is the computer's address; and a
 * page is let go of by whichever window onto the computer closes it.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { relayTransport, webCrypto } from '@localix-code/transport-relay'
import type { PageState, WebPages } from '@localix-code/ui'

import { Carriers } from '../src/host/carriers.ts'
import { farPages } from '../src/host/far-pages.ts'
import type { ConnHeard, Loopback, LoopbackConn } from '../src/host/far-ports.ts'
import { farPorts } from '../src/host/far-ports.ts'
import { farPagesOf, setDeviceLoopback, setDevicePages } from '../src/host/platform/device-pages.ts'

const settled = () => new Promise((done) => setTimeout(done, 0))

/** A device whose number for a port is `at`, and what was asked of it. */
function device(at: (port: number) => number = (port) => port) {
  const log: string[] = []
  const takers = new Map<string, (conn: LoopbackConn) => ConnHeard>()
  const loopback: Loopback = {
    listen: (key, port, opened) => {
      log.push(`listen ${key}`)
      takers.set(key, opened)
      return Promise.resolve({ at: at(port), stop: () => void log.push(`stop ${key}`) })
    },
  }
  return { log, loopback, takers }
}

function shell(picked: { url: string } | null = null) {
  const log: string[] = []
  const heard = new Map<string, (state: PageState) => void>()
  const pages = {
    open: (id: string, url: string) => void log.push(`open ${id} ${url}`),
    close: (id: string) => void log.push(`close ${id}`),
    go: (id: string, where: unknown) =>
      void log.push(`go ${id} ${typeof where === 'string' ? where : JSON.stringify(where)}`),
    follow: (id: string, hear: (state: PageState) => void) => {
      heard.set(id, hear)
      return () => undefined
    },
    pick: () => Promise.resolve(picked),
  } as unknown as WebPages
  return { log, pages, tell: (id: string, state: PageState) => heard.get(id)?.(state) }
}

const state = (url: string, failed: string | null = null): PageState => ({
  url,
  title: '',
  loading: false,
  back: false,
  forward: false,
  failed,
  epoch: null,
})

describe("a far computer's pages", () => {
  test('its loopback opens through its port, held while a page is on it', async () => {
    const { log, loopback } = device()
    const { log: asked, pages } = shell()
    const far = farPages(pages, farPorts(loopback, 'mac', new Carriers()), () => 'MacBook Pro')
    far.open('a', 'http://127.0.0.1:5394/code/')
    far.open('b', 'http://localhost:5394/')
    far.open('c', 'https://localix.ai/')
    await settled()
    expect(log).toEqual(['listen mac:5394'])
    expect(asked.toSorted()).toEqual([
      'open a http://127.0.0.1:5394/code/',
      'open b http://localhost:5394/',
      'open c https://localix.ai/',
    ])
    far.close('a')
    await settled()
    expect(log).toEqual(['listen mac:5394'])
    far.go('b', { url: 'https://example.com/' })
    await settled()
    expect(log).toEqual(['listen mac:5394', 'stop mac:5394'])
  })

  test('on another number here, the address is still the one pressed', async () => {
    const { loopback } = device(() => 40_001)
    const { log: asked, pages, tell } = shell()
    const far = farPages(pages, farPorts(loopback, 'mac', new Carriers()), () => 'MacBook Pro')
    const seen: PageState[] = []
    far.follow('a', (now) => void seen.push(now))
    far.open('a', 'http://localhost:3000/x?y=1')
    await settled()
    expect(asked).toEqual(['open a http://localhost:40001/x?y=1'])
    tell('a', state('http://localhost:40001/next'))
    expect(seen.at(-1)).toMatchObject({ url: 'http://localhost:3000/next', on: 'MacBook Pro' })
  })

  test('a page closed before its port came lets the port go, and opens nothing', async () => {
    const { log, loopback } = device()
    const { log: asked, pages } = shell()
    const far = farPages(pages, farPorts(loopback, 'mac', new Carriers()), () => 'MacBook Pro')
    far.open('a', 'http://localhost:3000/')
    far.close('a')
    await settled()
    expect([asked, log]).toEqual([['close a'], ['listen mac:3000', 'stop mac:3000']])
  })

  test('a connection made before the window has one waits for it; a loss is said', async () => {
    const { loopback, takers } = device()
    const { pages, tell } = shell()
    const carriers = new Carriers()
    const ports = farPorts(loopback, 'mac', carriers)
    const far = farPages(pages, ports, () => 'MacBook Pro')
    const seen: PageState[] = []
    far.follow('a', (now) => void seen.push(now))
    far.open('a', 'http://localhost:3000/')
    await settled()
    const dropped: string[] = []
    const conn = takers.get('mac:3000')?.({
      write: () => Promise.resolve(),
      end: () => undefined,
      drop: () => void dropped.push('drop'),
      took: () => undefined,
    })
    conn?.bytes(new Uint8Array([1]))
    expect(dropped).toEqual([])
    carriers.next().drop()
    await settled()
    expect(dropped).toEqual(['drop'])
    tell('a', state('http://localhost:3000/', 'No server answered at this address.'))
    expect(seen.at(-1)?.failed).toBe('MacBook Pro could not be reached.')
  })
})

const REFUSED = 'No server answered at this address.'

/** Page `a` opened at `first`, gone on to another site, and what it says since. */
async function left(first: string, at?: (port: number) => number) {
  const { log, loopback } = device(at)
  const { log: asked, pages, tell } = shell()
  const far = farPages(pages, farPorts(loopback, 'mac', new Carriers()), () => 'MacBook Pro')
  const seen: PageState[] = []
  far.follow('a', (now) => void seen.push(now))
  far.open('a', first)
  await settled()
  far.go('a', { url: 'https://example.com/' })
  await settled()
  log.length = 0
  asked.length = 0
  return { log, asked, far, seen, tell }
}

describe('an address whose port was let go', () => {
  test('is taken again as Back comes to it, and loaded once', async () => {
    const { log, asked, far, seen, tell } = await left('http://localhost:3000/')
    far.go('a', 'back')
    tell('a', state('http://localhost:3000/x', REFUSED))
    tell('a', state('http://localhost:3000/x', REFUSED))
    expect(seen.at(-1)).toMatchObject({ failed: null, loading: true })
    await settled()
    expect(log).toEqual(['listen mac:3000'])
    expect(asked).toEqual(['go a back', 'go a {"url":"http://localhost:3000/x"}'])
    // Still no server there: said, and not asked again.
    tell('a', state('http://localhost:3000/x', REFUSED))
    await settled()
    expect(seen.at(-1)?.failed).toBe(REFUSED)
    expect(asked).toHaveLength(2)
  })

  test("at a number of this device's own is the computer's port on its new number", async () => {
    let next = 40_000
    const { asked, seen, tell } = await left('http://localhost:3000/', () => (next += 1))
    tell('a', state('http://localhost:40001/x', REFUSED))
    await settled()
    expect(asked).toEqual(['go a {"url":"http://localhost:40002/x"}'])
    tell('a', state('http://localhost:40002/x'))
    expect(seen.at(-1)).toMatchObject({ url: 'http://localhost:3000/x', on: 'MacBook Pro' })
  })

  test('gives way to what the person asks meanwhile', async () => {
    const { log, asked, far, tell } = await left('http://localhost:3000/')
    tell('a', state('http://localhost:3000/', REFUSED))
    far.go('a', 'back')
    await settled()
    expect(asked).toEqual(['go a back'])
    expect(log).toEqual(['listen mac:3000', 'stop mac:3000'])
  })

  test('a port the page was never opened on is not listened for', async () => {
    const { log, asked, seen, tell } = await left('http://localhost:3000/')
    tell('a', state('http://localhost:5173/', REFUSED))
    await settled()
    expect([log, asked]).toEqual([[], []])
    expect(seen.at(-1)?.failed).toBe(REFUSED)
  })

  test('a port this device cannot listen for now is said after one load', async () => {
    const { log: asked, pages, tell } = shell()
    let free = true
    const loopback: Loopback = {
      listen: (_key, port) =>
        free
          ? Promise.resolve({ at: port, stop: () => undefined })
          : Promise.reject(new Error('no')),
    }
    const far = farPages(pages, farPorts(loopback, 'mac', new Carriers()), () => 'MacBook Pro')
    const seen: PageState[] = []
    far.follow('a', (now) => void seen.push(now))
    far.open('a', 'http://localhost:3000/')
    await settled()
    far.go('a', { url: 'https://example.com/' })
    free = false
    asked.length = 0
    for (let time = 0; time < 3; time += 1) {
      tell('a', state('http://localhost:3000/', REFUSED))
      await settled()
    }
    expect(asked).toEqual(['go a {"url":"http://localhost:3000/"}'])
    expect(seen.at(-1)?.failed).toBe(REFUSED)
  })
})

test('an address loaded on its new number is loaded so once: Back goes on past it', async () => {
  let next = 40_000
  const { asked, far, seen, tell } = await left('http://localhost:3000/', () => (next += 1))
  tell('a', state('http://localhost:40001/x', REFUSED))
  await settled()
  tell('a', state('http://localhost:40002/x'))
  asked.length = 0
  // The load on the new number stands after the old one in the page's history.
  far.go('a', 'back')
  tell('a', state('http://localhost:40001/x', REFUSED))
  await settled()
  expect(asked).toEqual(['go a back'])
  expect(seen.at(-1)).toMatchObject({ url: 'http://localhost:3000/x', failed: REFUSED })
  // Asked for again, it is loaded again.
  far.go('a', 'reload')
  tell('a', state('http://localhost:40001/x', REFUSED))
  await settled()
  expect(asked.at(-1)).toBe('go a {"url":"http://localhost:40002/x"}')
})

describe("what a page says at this device's own number", () => {
  test("a picked element is on the computer's address", async () => {
    const { loopback } = device(() => 40_001)
    const { pages } = shell({ url: 'http://localhost:40001/x' })
    const far = farPages(pages, farPorts(loopback, 'mac', new Carriers()), () => 'MacBook Pro')
    far.open('a', 'http://localhost:3000/x')
    await settled()
    expect(await far.pick('a')).toMatchObject({ url: 'http://localhost:3000/x' })
  })

  test('a window it asks for opens through the same port of the computer', async () => {
    const { log, loopback } = device(() => 40_001)
    const { log: asked, pages, tell } = shell()
    const far = farPages(pages, farPorts(loopback, 'mac', new Carriers()), () => 'MacBook Pro')
    const seen: PageState[] = []
    far.follow('b', (now) => void seen.push(now))
    far.open('a', 'http://localhost:3000/')
    await settled()
    far.open('b', 'http://localhost:40001/new')
    await settled()
    expect(log).toEqual(['listen mac:3000'])
    expect(asked.at(-1)).toBe('open b http://localhost:40001/new')
    tell('b', state('http://localhost:40001/new'))
    expect(seen.at(-1)?.url).toBe('http://localhost:3000/new')
  })
})

test.each(['[::1]', '127.0.0.2'])(
  'a server at %s opens where this device listens, its address as pressed',
  async (host) => {
    const { loopback } = device()
    const { log: asked, pages, tell } = shell()
    const far = farPages(pages, farPorts(loopback, 'mac', new Carriers()), () => 'MacBook Pro')
    const seen: PageState[] = []
    far.follow('a', (now) => void seen.push(now))
    far.open('a', `http://${host}:3000/x`)
    await settled()
    expect(asked).toEqual(['open a http://127.0.0.1:3000/x'])
    tell('a', state('http://127.0.0.1:3000/x'))
    expect(seen.at(-1)).toMatchObject({ url: `http://${host}:3000/x`, on: 'MacBook Pro' })
  },
)

describe('two windows onto one computer, one after the other', () => {
  afterEach(() => {
    setDevicePages(null)
    setDeviceLoopback(null)
  })

  test("the second closes the first's page and its port, under the computer's new name", async () => {
    const { log, loopback } = device()
    const { pages, tell } = shell()
    setDevicePages(pages)
    setDeviceLoopback(loopback)
    farPagesOf('mac', 'Mac')?.open('a', 'http://localhost:3000/')
    await settled()
    const second = farPagesOf('mac', 'Studio')
    const seen: PageState[] = []
    second?.follow('a', (now) => void seen.push(now))
    tell('a', state('http://localhost:3000/'))
    expect(seen.at(-1)?.on).toBe('Studio')
    second?.open('a', 'http://localhost:3000/')
    await settled()
    second?.close('a')
    await settled()
    expect(log).toEqual(['listen mac:3000', 'stop mac:3000'])
  })
})

test('a connection let go before its first message lets its ports go: a page waits for the next', async () => {
  const { loopback, takers } = device()
  const carriers = new Carriers()
  const ports = farPorts(loopback, 'mac', carriers)
  await ports.hold(3000)
  const dropped: string[] = []
  const connect = () =>
    takers.get('mac:3000')?.({
      write: () => Promise.resolve(),
      end: () => undefined,
      drop: () => void dropped.push('drop'),
      took: () => undefined,
    })
  // The window closed while its connection was being made: the transport is closed unsent.
  const target = { streams: carriers.next() } as unknown as Parameters<typeof relayTransport>[1]
  connect()
  relayTransport(webCrypto, target).close()
  await settled()
  expect(dropped).toEqual(['drop'])
  connect()
  await settled()
  expect(dropped).toEqual(['drop'])
  carriers.next().drop()
  expect(dropped).toEqual(['drop', 'drop'])
})
