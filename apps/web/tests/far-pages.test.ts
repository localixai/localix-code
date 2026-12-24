/**
 * An address of the loopback in a window onto a computer elsewhere (TERM-165): the page opens
 * through that computer's port, the address staying as it was pressed; the port is listened for
 * while a page is on it and no longer; what the browser and the computer say to each other goes
 * both ways, waiting for the window's connection when it is being made; and why nothing came is
 * said by the computer's name.
 */
import { describe, expect, test } from 'bun:test'
import type { PageState, WebPages } from '@localix-code/ui'

import { farPages } from '../src/host/far-pages.ts'
import type { ConnHeard, Loopback, LoopbackConn } from '../src/host/far-ports.ts'
import { farPorts } from '../src/host/far-ports.ts'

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

function shell() {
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
    const far = farPages(pages, farPorts(loopback, 'mac'), 'MacBook Pro')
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
    const far = farPages(pages, farPorts(loopback, 'mac'), 'MacBook Pro')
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
    const far = farPages(pages, farPorts(loopback, 'mac'), 'MacBook Pro')
    far.open('a', 'http://localhost:3000/')
    far.close('a')
    await settled()
    expect([asked, log]).toEqual([['close a'], ['listen mac:3000', 'stop mac:3000']])
  })

  test('a connection made before the window has one waits for it; a loss is said', async () => {
    const { loopback, takers } = device()
    const { pages, tell } = shell()
    const ports = farPorts(loopback, 'mac')
    const far = farPages(pages, ports, 'MacBook Pro')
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
    ports.connecting().drop()
    await settled()
    expect(dropped).toEqual(['drop'])
    tell('a', state('http://localhost:3000/', 'No server answered at this address.'))
    expect(seen.at(-1)?.failed).toBe('MacBook Pro could not be reached.')
  })
})
