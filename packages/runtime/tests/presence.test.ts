/**
 * A page's moments as every host hears them (`src/presence.ts`): how long it was away by the wall
 * clock whatever order a browser tells its return in, a network that is another one, and the
 * returns a host's lists and sessions ask again at. And the clock the core lives by.
 */
import { beforeEach, describe, expect, test } from 'bun:test'

import type { PageMoment } from '../src/presence.ts'
import { followHidden, followPresence, followReturns } from '../src/presence.ts'
import { steadyClock } from '../src/steady-clock.ts'

class Page extends EventTarget {
  readonly document = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  readonly navigator = {
    onLine: true,
    connection: Object.assign(new EventTarget(), { type: 'wifi' }),
  }

  see(state: 'visible' | 'hidden'): void {
    this.document.visibilityState = state
    this.document.dispatchEvent(new Event('visibilitychange'))
  }

  show(persisted: boolean): void {
    this.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }))
  }

  on(kind: 'wifi' | 'cellular'): void {
    this.navigator.connection.type = kind
    this.navigator.connection.dispatchEvent(new Event('change'))
  }

  network(online: boolean): void {
    this.navigator.onLine = online
    this.dispatchEvent(new Event(online ? 'online' : 'offline'))
  }
}

let page: Page
let now: number
let heard: PageMoment[]

beforeEach(() => {
  page = new Page()
  now = 1_000_000
  heard = []
  followPresence(
    page,
    (moment) => heard.push(moment),
    () => now,
  )
})

const away = () => Math.max(...heard.map((moment) => moment.away))

const HIDE = () => page.see('hidden')

describe('a page that comes back', () => {
  const RETURNS: Readonly<Record<string, readonly (() => void)[]>> = {
    'shown, then thawed': [
      () => page.see('visible'),
      () => page.document.dispatchEvent(new Event('resume')),
    ],
    'thawed while still hidden, then shown': [
      () => page.document.dispatchEvent(new Event('resume')),
      () => page.see('visible'),
    ],
    'focused before it is shown': [
      () => page.dispatchEvent(new Event('focus')),
      () => page.see('visible'),
      () => page.dispatchEvent(new Event('focus')),
    ],
    'out of the cache': [
      () => {
        page.document.visibilityState = 'visible'
        page.show(true)
      },
    ],
  }
  for (const [name, moments] of Object.entries(RETURNS))
    test(`${name}: its whole absence is told once`, () => {
      HIDE()
      page.document.dispatchEvent(new Event('freeze'))
      page.dispatchEvent(new Event('pagehide'))
      now += 65_000
      for (const moment of moments) moment()
      expect(away()).toBe(65_000)
      expect(heard.filter((moment) => moment.away > 0)).toHaveLength(1)
      expect(heard.at(-1)).toMatchObject({ shown: true })
    })

  test('a first load and a focus in view are no absence', () => {
    page.show(false)
    now += 60_000
    page.dispatchEvent(new Event('focus'))
    expect(heard).toEqual([{ shown: true, online: true, away: 0, moved: false, focused: true }])
  })
})

test('another kind of network, or one that is back, is told; the same one said again is not', () => {
  page.on('wifi')
  expect(heard).toEqual([])
  page.on('cellular')
  page.network(false)
  page.network(true)
  expect(heard.map(({ online, moved }) => [online, moved])).toEqual([
    [true, true],
    [false, false],
    [true, true],
  ])
})

test('what asks again does so on a return in view, less on a focus, and never while hidden', () => {
  const asked: string[] = []
  const stops = [
    followReturns(
      page,
      () => asked.push('again'),
      () => asked.push('focused'),
    ),
    followHidden(page, () => asked.push('hidden')),
  ]
  page.dispatchEvent(new Event('focus'))
  page.see('hidden')
  page.network(false)
  page.network(true)
  page.see('visible')
  page.network(true)
  expect(asked).toEqual(['focused', 'hidden', 'hidden', 'hidden', 'again', 'again'])
  for (const stop of stops) stop()
  page.see('hidden')
  expect(asked).toHaveLength(6)
})

test('the core’s clock goes on through a sleep and never back', () => {
  let [wall, running] = [5_000, 0]
  const clock = steadyClock(
    () => wall,
    () => running,
  )
  wall += 3_600_000
  expect(clock()).toBe(3_605_000)
  // The wall set an hour back while a second passed.
  wall -= 3_600_000
  running += 1_000
  expect(clock()).toBe(3_606_000)
  wall += 500
  running += 500
  expect(clock()).toBe(3_606_500)
})
