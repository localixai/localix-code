/**
 * What a held page does besides what it shows: the requests an act is worth waiting for and for how
 * long, those that failed, the console, downloads and windows, each told once; the clock is the
 * test's.
 */
import { describe, expect, test } from 'bun:test'

import { isLocal, PageWatch } from '../src/hands/page-watch.ts'

function watched(url = 'https://www.shop.test/cart') {
  let now = 1000
  const watch = new PageWatch(() => now)
  watch.url = url
  const sent = (requestId: string, to: string, type = 'Fetch') =>
    watch.heard('Network.requestWillBeSent', {
      requestId,
      type,
      request: { url: to, method: 'POST' },
    })
  return { watch, sent, pass: (ms: number) => (now += ms) }
}

/** Whether `work` has settled by the next turn. */
const settled = async (work: Promise<unknown>): Promise<boolean> => {
  let done = false
  void work.then(() => (done = true))
  await Bun.sleep(0)
  return done
}

describe('the requests of an act', () => {
  test('are waited for until they are answered', async () => {
    const { watch, sent } = watched()
    sent('1', 'https://api.shop.test/pay')
    const quiet = watch.quiet(1000)
    expect(await settled(quiet)).toBe(false)
    watch.heard('Network.loadingFinished', { requestId: '1' })
    expect(await settled(quiet)).toBe(true)
    expect(await quiet).toBe(true)
  })

  test('sent before the act, or that bring nothing to draw, are not', async () => {
    const { watch, sent, pass } = watched()
    sent('1', 'https://api.shop.test/poll')
    pass(10)
    sent('2', 'https://www.shop.test/logo.png', 'Image')
    sent('3', 'https://www.shop.test/seen', 'Ping')
    expect(await watch.quiet(1005)).toBe(false)
  })

  test("another site's are waited for less than the page's own", async () => {
    const { watch, sent, pass } = watched()
    sent('1', 'https://stats.example/collect')
    pass(2000)
    expect(await watch.quiet(1000)).toBe(false)
    sent('2', 'https://www.shop.test/api/pay?id=7')
    pass(2000)
    const quiet = watch.quiet(1000)
    expect(await settled(quiet)).toBe(false)
    watch.heard('Network.loadingFinished', { requestId: '2' })
    expect(await quiet).toBe(true)
  })

  test('are nobody’s once the page went on', async () => {
    const { watch, sent } = watched()
    sent('1', 'https://www.shop.test/pay')
    const quiet = watch.quiet(1000)
    watch.heard('Page.frameNavigated', { frame: { url: 'https://www.shop.test/done' } })
    expect(await settled(quiet)).toBe(true)
  })
})

describe('what is told', () => {
  test("a request of the page's own that failed, another site's not", () => {
    const { watch, sent } = watched()
    sent('1', 'https://www.shop.test/api/save')
    sent('2', 'https://ads.example/x')
    for (const requestId of ['1', '2'])
      watch.heard('Network.responseReceived', { requestId, response: { status: 500 } })
    sent('3', 'https://www.shop.test/api/load')
    watch.heard('Network.loadingFailed', { requestId: '3', errorText: 'net::ERR_FAILED' })
    expect(watch.drain().map((one) => one.text)).toEqual([
      'a request failed: POST /api/save 500',
      'a request failed: POST /api/load (net::ERR_FAILED)',
    ])
    expect(watch.drain()).toEqual([])
  })

  test('errors of the page and of its console, each once, and at most a few', () => {
    const { watch } = watched('http://localhost:5173/')
    const threw = (description: string) =>
      watch.heard('Runtime.exceptionThrown', {
        exceptionDetails: {
          text: 'Uncaught',
          url: 'http://localhost:5173/src/app.tsx?t=1',
          lineNumber: 11,
          exception: { description: `${description}\n    at App` },
        },
      })
    threw('TypeError: x is undefined')
    threw('TypeError: x is undefined')
    watch.heard('Runtime.consoleAPICalled', { type: 'log', args: [{ value: 'hi' }] })
    watch.heard('Runtime.consoleAPICalled', {
      type: 'error',
      args: [{ value: 'Failed' }, { value: 7 }],
    })
    const told = watch.drain().map((one) => one.text)
    expect(told).toEqual([
      'an error in the page: TypeError: x is undefined (/src/app.tsx?…:12)',
      'the console, error: Failed 7',
    ])
    for (let n = 0; n < 9; n++) threw(`Error: ${n}`)
    expect(watch.drain()).toHaveLength(5)
  })

  test('the console of this computer’s own page alone, wherever its tab goes after it', () => {
    const { watch } = watched('http://localhost:3000/')
    const fails = () => {
      watch.heard('Runtime.consoleAPICalled', { type: 'error', args: [{ value: 'Failed' }] })
      watch.heard('Runtime.exceptionThrown', { exceptionDetails: { text: 'Uncaught' } })
      return watch.drain().length
    }
    const goes = (url: string) => watch.heard('Page.frameNavigated', { frame: { url } })
    expect(fails()).toBe(2)
    goes('https://id.example/login?token=1')
    expect(fails()).toBe(0)
    goes('http://localhost:3000/back')
    expect(fails()).toBe(2)
  })

  test('a download by its name, and the windows opened once', () => {
    const { watch } = watched()
    watch.heard('Page.downloadWillBegin', { suggestedFilename: 'report.csv' })
    watch.heard('Page.windowOpen', { url: 'https://id.example/login' })
    expect(watch.drain()).toEqual([{ kind: 'download', text: 'a download began: report.csv' }])
    expect(watch.opened()).toEqual(['https://id.example/login'])
    expect(watch.opened()).toEqual([])
  })
})

test('this computer’s own addresses', () => {
  for (const own of [
    'http://localhost:3000/',
    'http://127.0.0.1/',
    'http://app.localhost/',
    'https://shop.test/',
  ])
    expect(isLocal(own)).toBe(true)
  for (const other of ['https://example.com/', 'https://localhost.evil.com/', 'about:blank', 'x'])
    expect(isLocal(other)).toBe(false)
})
