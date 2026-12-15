/**
 * TERM-118 E5.5, the load part, in Chromium alone (its name is not the other engines' pattern in
 * `playwright.config.ts`; the heap and ports are read through Chromium's protocol): fifty connections to the machine opened, asked
 * once and closed, one after another. Afterwards no socket is left open and no timer is left
 * waiting, no message port is left alive, and the heap after a full collection grew by less than
 * a megabyte; the time the
 * cycles took and the figures are attached.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

import { ended, shownCode, startEnrolment } from '../../support/enrolment.ts'
import type { RelayRig } from '../../support/relay-rig.ts'
import { startRig } from '../../support/relay-rig.ts'
import { TEST_PAGE } from '../../support/test-page.ts'
import { withRelay } from '../../support/relay.ts'

test.describe.configure({ timeout: 300_000 })

let rig: RelayRig
test.beforeEach(async () => {
  rig = await startRig(TEST_PAGE)
})
test.afterEach(async () => {
  await rig.stop()
})

/** Alive now, and made since counting began. */
type Counted = { sockets: number; timers: number; made: { sockets: number; timers: number } }
type Rigged = {
  relayOpen: (ready: unknown) => Promise<boolean>
  relayHeld: () => Promise<{ ended: string | null; answers: boolean }>
  relayClose: () => Promise<void>
  relayLeaks: () => Counted
}

/** Counts, from now on, every socket the page makes and every timer it sets, and which live. */
function counting(): void {
  const made = { sockets: 0, timers: 0 }
  const sockets = new Set<WebSocket>()
  const Socket = WebSocket
  globalThis.WebSocket = class extends Socket {
    constructor(...given: ConstructorParameters<typeof WebSocket>) {
      super(...given)
      sockets.add(this)
      made.sockets += 1
      this.addEventListener('close', () => sockets.delete(this))
    }
  }
  const live = new Set<ReturnType<typeof setTimeout>>()
  const set = globalThis.setTimeout.bind(globalThis)
  const clear = globalThis.clearTimeout.bind(globalThis)
  globalThis.setTimeout = ((ring: () => void, ms?: number) => {
    const id = set(() => {
      live.delete(id)
      ring()
    }, ms)
    live.add(id)
    made.timers += 1
    return id
  }) as typeof setTimeout
  globalThis.clearTimeout = ((id: ReturnType<typeof setTimeout>) => {
    live.delete(id)
    clear(id)
  }) as typeof clearTimeout
  Object.assign(globalThis, {
    relayLeaks: () => ({ sockets: sockets.size, timers: live.size, made: { ...made } }),
  })
}

/** The page's heap and its live message ports after a full collection, from Chromium itself. */
async function measured(page: Page): Promise<() => Promise<{ heap: number; ports: number }>> {
  const cdp = await page.context().newCDPSession(page)
  return async () => {
    await cdp.send('HeapProfiler.collectGarbage')
    const heap = (await cdp.send('Runtime.getHeapUsage')).usedSize
    // A port with a listener lives as long as the page does.
    const proto = await cdp.send('Runtime.evaluate', { expression: 'MessagePort.prototype' })
    const found = await cdp.send('Runtime.queryObjects', {
      prototypeObjectId: proto.result.objectId ?? '',
    })
    const length = await cdp.send('Runtime.callFunctionOn', {
      objectId: found.objects.objectId ?? '',
      functionDeclaration: 'function () { return this.length }',
      returnByValue: true,
    })
    return { heap, ports: length.result.value as number }
  }
}

/** `count` connections opened, asked once and closed, one after another. */
async function cycles(page: Page, count: number): Promise<void> {
  for (let cycle = 0; cycle < count; cycle += 1) {
    const answered = await page.evaluate(async (ready) => {
      const rigged = globalThis as unknown as Rigged
      await rigged.relayOpen(ready)
      const held = await rigged.relayHeld()
      await rigged.relayClose()
      return held.answers
    }, rig.ready)
    expect(answered).toBe(true)
  }
}

const leaks = (page: Page) => page.evaluate(() => (globalThis as unknown as Rigged).relayLeaks())

test('fifty connections opened and closed leave no socket and no timer behind', async ({
  page,
}) => {
  await withRelay(page)
  await page.evaluate(counting)
  await startEnrolment(page, rig)
  await rig.ask({ requests: {} })
  await rig.ask({ approve: await shownCode(page) })
  expect(await ended(page)).toMatchObject({ ended: 'joined' })
  await page.waitForFunction(() => (globalThis as unknown as Rigged).relayLeaks().sockets === 0)
  const before = await leaks(page)
  const measure = await measured(page)
  // Warmed first: the first connections load code and keys the page then keeps.
  await cycles(page, 10)
  const at = await measure()
  const started = Date.now()
  await cycles(page, 50)
  const took = Date.now() - started
  await page.waitForFunction(() => (globalThis as unknown as Rigged).relayLeaks().sockets === 0)
  const after = await leaks(page)
  // The counting saw the work: a socket a cycle at least, and the timers they set.
  expect(after.made.sockets - before.made.sockets).toBeGreaterThanOrEqual(60)
  expect(after.made.timers - before.made.timers).toBeGreaterThan(0)
  expect(after.sockets).toBe(0)
  expect(after.timers).toBeLessThanOrEqual(before.timers)
  const end = await measure()
  // Connections share what they schedule on: none leaves a channel behind.
  expect(end.ports - at.ports).toBe(0)
  // A cycle that kept anything would grow the heap by its fifty copies.
  expect(end.heap - at.heap).toBeLessThan(1_000_000)
  const figures = {
    cycles: 50,
    ms: took,
    perCycleMs: Math.round(took / 50),
    at,
    end,
    before,
    after,
  }
  await test.info().attach('cycles', { body: JSON.stringify(figures) })
})
