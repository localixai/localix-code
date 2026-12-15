/**
 * TERM-118 E5.3 in each engine: a page removed from its account's log while its stream to the
 * machine is open loses it at once: the SDK connection ends once, with the kind `trust`, and a
 * request after it is not answered; a new connection is refused, and the device machine finds
 * the page removed. Nothing tries again by itself. The machine ends the stream even when the
 * relay does not cut the removed page's sockets: the relay is never what revocation rests on.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

import { ended, kept, shownCode, startEnrolment } from '../../support/enrolment.ts'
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

type HeldState = { ended: string | null; answers: boolean }
type Rigged = {
  relayOpen: (ready: unknown) => Promise<boolean>
  relayHeld: () => Promise<HeldState>
  relayRefused: (ready: unknown) => Promise<string>
  relayStanding: (ready: unknown) => Promise<string>
}
const page$ = (page: Page) => ({
  open: () =>
    page.evaluate((ready) => (globalThis as unknown as Rigged).relayOpen(ready), rig.ready),
  held: () => page.evaluate(() => (globalThis as unknown as Rigged).relayHeld()),
  refused: () =>
    page.evaluate((ready) => (globalThis as unknown as Rigged).relayRefused(ready), rig.ready),
  standing: () =>
    page.evaluate((ready) => (globalThis as unknown as Rigged).relayStanding(ready), rig.ready),
})

async function removedWhileOpen(page: Page, lie: string | null): Promise<void> {
  if (lie) await rig.ask({ lie })
  await withRelay(page)
  await startEnrolment(page, rig)
  await rig.ask({ requests: {} })
  await rig.ask({ approve: await shownCode(page) })
  expect(await ended(page)).toMatchObject({ ended: 'joined' })
  const it = page$(page)
  expect(await it.open()).toBe(true)
  expect(await it.held()).toEqual({ ended: null, answers: true })

  const { id } = (await kept(page, rig)) as { id: string }
  expect(((await rig.ask({ remove: id }))['remove'] as { code: number }).code).toBe(0)
  await page.waitForFunction(() =>
    (globalThis as unknown as { relayHeld: () => Promise<{ ended: string | null }> })
      .relayHeld()
      .then((h) => h.ended !== null),
  )
  const after = await it.held()
  // The relay cuts a removed device's sockets (4410); when it does not, the machine ends the
  // stream itself (4403 revoked).
  const by = lie === 'keep_removed' ? 'closed 4403' : 'closed 4410'
  expect(JSON.parse(after.ended ?? '{}')).toMatchObject({ kind: 'trust', detail: by })
  expect(after.answers).toBe(false)

  expect(await it.refused()).not.toBe('connected')
  expect(await it.standing()).toBe('removed')
}

test('a page removed while its stream is open loses it at once and is refused after', async ({
  page,
}) => {
  await removedWhileOpen(page, null)
})

test("the machine ends the stream itself when the relay keeps a removed page's sockets", async ({
  page,
}) => {
  await removedWhileOpen(page, 'keep_removed')
})

/** The page enrolled again from where it stands, by a fresh code. */
async function joined(page: Page): Promise<void> {
  await startEnrolment(page, rig)
  await rig.ask({ requests: {} })
  await rig.ask({ approve: await shownCode(page) })
  expect(await ended(page)).toMatchObject({ ended: 'joined' })
}

test('a removed page added again reaches its machine only by a new connection', async ({
  page,
}) => {
  await removedWhileOpen(page, null)
  await joined(page)
  const it = page$(page)
  expect(await it.held()).toMatchObject({ answers: false })
  expect(await it.open()).toBe(true)
  expect(await it.held()).toEqual({ ended: null, answers: true })
})

test('two tabs with open streams both lose them when the page is removed', async ({ context }) => {
  const [one, two] = [await context.newPage(), await context.newPage()]
  await Promise.all([withRelay(one), withRelay(two)])
  await joined(one)
  const [first, second] = [page$(one), page$(two)]
  expect(await first.open()).toBe(true)
  expect(await second.open()).toBe(true)
  const { id } = (await kept(one, rig)) as { id: string }
  await rig.ask({ remove: id })
  for (const tab of [one, two]) {
    await tab.waitForFunction(() =>
      (globalThis as unknown as Rigged).relayHeld().then((now) => now.ended !== null),
    )
  }
  expect((await first.held()).answers).toBe(false)
  expect((await second.held()).answers).toBe(false)
})

/** The page removed while the machine's answer in the handshake is held: it never connects, its
 *  end is said once, and the answer let go after it changes nothing. */
async function removedInHandshake(page: Page, lie: string | null): Promise<string> {
  if (lie) await rig.ask({ lie })
  await withRelay(page)
  await joined(page)
  await rig.ask({ holdAnswer: {} })
  await page.evaluate((ready) => {
    const pending = (globalThis as unknown as Rigged).relayRefused(ready)
    Object.assign(globalThis, { relayPending: pending })
  }, rig.ready)
  await rig.ask({ answerHeld: {} })
  const { id } = (await kept(page, rig)) as { id: string }
  expect(((await rig.ask({ remove: id }))['remove'] as { code: number }).code).toBe(0)
  await rig.ask({ releaseAnswer: {} })
  const said = await page.evaluate(
    () => (globalThis as unknown as { relayPending: Promise<string> }).relayPending,
  )
  expect(said).not.toBe('connected')
  // Nothing more comes of it: no second end, no connection tried again by itself.
  expect(await page$(page).held()).toMatchObject({ ended: said, answers: false })
  return said
}

test('a page removed during the handshake never connects', async ({ page }) => {
  expect(JSON.parse(await removedInHandshake(page, null))).toMatchObject({ kind: 'trust' })
})

test('a page removed during the handshake never connects, its sockets kept by the relay', async ({
  page,
}) => {
  // The machine took the handshake while the page was still in the log; the page reads the log
  // again before it takes the answer, and finds itself removed.
  expect(JSON.parse(await removedInHandshake(page, 'keep_removed'))).toMatchObject({
    kind: 'trust',
    detail: 'this page is no longer in the log',
  })
})
