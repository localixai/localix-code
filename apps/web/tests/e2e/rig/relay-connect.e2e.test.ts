/**
 * TERM-118's checkpoint E4 in each engine: a page that enrolled reaches its machine through the
 * relay with `IK` to the Noise key its own checked log holds, and the localixd SDK speaks
 * over it unchanged: one `initialize` (inside the handshake), the machine's id in its answer, then
 * `session/list` and `_ai.localix/projects/list` answered through sealed frames. A machine the
 * relay lists as admitting by the account is opened to the key it lists, but never to one the
 * page's own checked log contradicts.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

import { ended, requested, shownCode } from '../../support/enrolment.ts'
import type { RelayRig } from '../../support/relay-rig.ts'
import { startRig } from '../../support/relay-rig.ts'
import { TEST_PAGE } from '../../support/test-page.ts'
import { withRelay } from '../../support/relay.ts'

test.describe.configure({ timeout: 180_000 })

let rig: RelayRig
test.beforeEach(async () => {
  rig = await startRig(TEST_PAGE)
})
test.afterEach(async () => {
  await rig.stop()
})

type Connect = {
  relayLong: (ready: unknown, bytes: number) => Promise<number[]>
  relayConnect: (ready: unknown) => Promise<Record<string, unknown>>
  relayRefused: (aimed: unknown) => Promise<string>
  relayLogKey: (ready: unknown) => Promise<string | null>
}

/** A Noise key made for the test, which no machine holds (base64url). */
const OTHER_KEY = Buffer.alloc(32, 9).toString('base64url')

/** A connection to the rig's machine, listed as admitting by the account with the key `listed`:
 *  how it ended, whether the relay was asked for a ticket, and whether anything sealed left. */
async function openedTo(page: Page, listed: string) {
  let tickets = 0
  let frames = 0
  page.on('request', (request) => {
    if (request.url().endsWith('/v1/ticket')) tickets += 1
  })
  page.on('websocket', (socket) =>
    socket.on('framesent', ({ payload }) => {
      if (typeof payload !== 'string') frames += 1
    }),
  )
  const end = await page.evaluate(
    (aimed) => (globalThis as unknown as Connect).relayRefused(aimed),
    { ...rig.ready, listed },
  )
  return { end, tickets, frames }
}

test('an enrolled page speaks to its machine through the relay with the SDK', async ({ page }) => {
  await withRelay(page)
  await requested(page, rig)
  await rig.ask({ approve: await shownCode(page) })
  expect(await ended(page)).toMatchObject({ ended: 'joined' })
  const said = await page.evaluate(
    (ready) => (globalThis as unknown as Connect).relayConnect(ready),
    rig.ready,
  )
  expect(said).toEqual({ machine: rig.ready.machine, protocol: 7, sessions: true, projects: true })
})

test('a long message tells how much of it waits, down to nothing, as the machine takes it', async ({
  page,
}) => {
  await withRelay(page)
  await requested(page, rig)
  await rig.ask({ approve: await shownCode(page) })
  expect(await ended(page)).toMatchObject({ ended: 'joined' })
  const left = await page.evaluate(
    (ready) => (globalThis as unknown as Connect).relayLong(ready, 12_000_000),
    rig.ready,
  )
  const whole = left[0] ?? 0
  expect(whole).toBeGreaterThan(4_000_000)
  expect(left.at(-1)).toBe(0)
  expect(left.every((waits, at) => at === 0 || waits <= (left[at - 1] ?? 0))).toBe(true)
  // It is told all along the way, not at its two ends alone.
  const steps = new Set(left.map((waits) => Math.floor((10 * waits) / whole)))
  expect(steps.size).toBe(11)
})

test("a key the relay lists against the page's own log is refused before anything is sent", async ({
  page,
}) => {
  await withRelay(page)
  await requested(page, rig)
  await rig.ask({ approve: await shownCode(page) })
  expect(await ended(page)).toMatchObject({ ended: 'joined' })
  const inLog = await page.evaluate(
    (ready) => (globalThis as unknown as Connect).relayLogKey(ready),
    rig.ready,
  )
  const against = await openedTo(page, OTHER_KEY)
  expect(against).toMatchObject({ tickets: 0, frames: 0 })
  expect(JSON.parse(against.end)).toMatchObject({ kind: 'trust' })
  // The key the log holds is the machine's own: the page goes on to the relay with it.
  expect(await openedTo(page, inLog ?? '')).toMatchObject({ tickets: 1 })
})

test('a page that keeps no log goes by the key the relay lists', async ({ page }) => {
  await withRelay(page)
  const { tickets } = await openedTo(page, OTHER_KEY)
  expect(tickets).toBe(1)
})
