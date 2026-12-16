/**
 * TERM-118's checkpoint E3 in each engine: a real browser page enrols in its account's trust
 * log through the relay at a real daemon (`localixd`'s `web-rig`). The machine lists the
 * request as a person viewing it does, the code the page shows is typed with `devices approve`,
 * and the page checks the log itself. Around it: a reload keeps the membership; a wrong code, a
 * denial and the person giving up end it with nothing in the log; a lost `done` still ends in
 * the log; two tabs ask once; a relay that rolls the log back is a conflict that stays until a
 * person starts the page's copy over.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

import {
  ended,
  enrolment,
  giveUp,
  kept,
  shownCode,
  startEnrolment,
  startOver,
} from '../../support/enrolment.ts'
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

/** The machine's requests once one is ready; what the page said if none comes. */
async function listedFor(page: Page): Promise<unknown[]> {
  try {
    return ((await rig.ask({ requests: {} }))['requests'] as { requests: unknown[] }).requests
  } catch (error) {
    const said = JSON.stringify(await enrolment(page))
    throw new Error(`${String(error)}; the page: ${said}`, { cause: error })
  }
}

/** A whole enrolment of `page`: asked, listed, typed, joined. */
async function enrolled(page: Page): Promise<void> {
  await withRelay(page)
  await startEnrolment(page, rig)
  expect(await listedFor(page)).toHaveLength(1)
  const approved = (await rig.ask({ approve: await shownCode(page) }))['approve'] as {
    code: number
  }
  expect(approved.code).toBe(0)
  expect(await ended(page)).toMatchObject({ ended: 'joined', failed: null })
}

test('a page enrols by the code the machine is typed, and stays enrolled after a reload', async ({
  page,
}) => {
  await enrolled(page)
  expect(await rig.ask({ log: {} })).toEqual({ log: 2 })
  const joined = await kept(page, rig)
  expect(joined).toMatchObject({ seq: 2, entries: 2 })
  await page.reload()
  await withRelay(page)
  await startEnrolment(page, rig)
  expect(await ended(page)).toMatchObject({ ended: 'joined', code: null })
  expect(await kept(page, rig)).toEqual(joined)
  expect(await rig.ask({ log: {} })).toEqual({ log: 2 })
})

test('a wrong code ends it as a mismatch, a denial as denied, and the log holds no page', async ({
  page,
}) => {
  await withRelay(page)
  await startEnrolment(page, rig)
  await listedFor(page)
  const code = await shownCode(page)
  await rig.ask({ approve: String((Number(code) + 1) % 1_000_000).padStart(6, '0') })
  expect(await ended(page)).toMatchObject({ ended: 'mismatch', failed: null })
  await startEnrolment(page, rig)
  await listedFor(page)
  expect(((await rig.ask({ deny: 'Test browser' }))['deny'] as { code: number }).code).toBe(0)
  expect(await ended(page)).toMatchObject({ ended: 'denied', failed: null })
  expect(await rig.ask({ log: {} })).toEqual({ log: 1 })
})

test('the person gives up before the machine looks and after the code shows; then enrols', async ({
  page,
}) => {
  await withRelay(page)
  await startEnrolment(page, rig)
  await giveUp(page)
  expect(await ended(page)).toMatchObject({ ended: 'user', failed: null })
  await startEnrolment(page, rig)
  expect(await listedFor(page)).toHaveLength(1)
  await shownCode(page)
  await giveUp(page)
  expect(await ended(page)).toMatchObject({ ended: 'user', failed: null })
  expect(await rig.ask({ log: {} })).toEqual({ log: 1 })
  await enrolled(page)
})

test('a done the relay swallows still ends in the log the page checks', async ({ page }) => {
  await rig.ask({ lie: 'swallow_done' })
  await enrolled(page)
  expect(await kept(page, rig)).toMatchObject({ seq: 2 })
})

test('two tabs ask once: the second waits and finds itself a member', async ({ context }) => {
  const [one, two] = [await context.newPage(), await context.newPage()]
  await Promise.all([withRelay(one), withRelay(two)])
  await Promise.all([startEnrolment(one, rig), startEnrolment(two, rig)])
  expect(await listedFor(one)).toHaveLength(1)
  const code = await Promise.race([shownCode(one), shownCode(two)])
  await rig.ask({ approve: code })
  expect(await ended(one)).toMatchObject({ ended: 'joined', failed: null })
  expect(await ended(two)).toMatchObject({ ended: 'joined', failed: null })
  expect(await rig.ask({ log: {} })).toEqual({ log: 2 })
})

test('a relay that rolls the log back is a conflict that stays when it tells the truth again', async ({
  page,
}) => {
  await enrolled(page)
  await rig.ask({ lie: 'rollback:1' })
  await startEnrolment(page, rig)
  expect((await ended(page)).failed).toContain('conflict')
  await rig.ask({ lie: 'none' })
  await startEnrolment(page, rig)
  expect((await ended(page)).failed).toContain('conflict')
  expect(await kept(page, rig)).toMatchObject({ seq: 2 })
  // A person starts the page's copy over: the log is read from its first entry again, and the
  // page, whose keys the true log holds, is a member with nothing asked.
  await startOver(page, rig)
  expect(await kept(page, rig)).toMatchObject({ seq: 0, entries: 0 })
  await startEnrolment(page, rig)
  expect(await ended(page)).toMatchObject({ ended: 'joined', failed: null })
  expect(await kept(page, rig)).toMatchObject({ seq: 2 })
})

test('a reload in the middle asks again, and the machine holds one request', async ({ page }) => {
  await withRelay(page)
  await startEnrolment(page, rig)
  await listedFor(page)
  await shownCode(page)
  await page.reload()
  await enrolled(page)
  expect(await rig.ask({ log: {} })).toEqual({ log: 2 })
})
