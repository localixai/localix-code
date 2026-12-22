/**
 * A test page's enrolment at the rig (`relay-rig.ts`): started, its request listed by the machine,
 * its code read, its end awaited, what it kept read back, and given up as a person would. A wait
 * that ends without what it waited for says what the page and the relay know of it.
 */
import type { Page } from '@playwright/test'

import { toldBy } from './page-told.ts'
import type { RelayRig } from './relay-rig.ts'

export type Enrolment = {
  /** The last step the page took: `started`, `asking` once its log is read and it is no member. */
  step: string
  code: string | null
  ended: string | null
  failed: string | null
}

type Rigged = {
  relayEnroll: (ready: unknown) => void
  relayEnrolment: Enrolment
  relayGiveUp: () => void
  relayKept: (ready: unknown) => Promise<Record<string, unknown> | null>
  relayStartOver: (ready: unknown) => Promise<void>
}

const enrolment = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as Rigged).relayEnrolment)

export const startEnrolment = (page: Page, rig: RelayRig) =>
  page.evaluate((ready) => (globalThis as unknown as Rigged).relayEnroll(ready), rig.ready)

export const giveUp = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as Rigged).relayGiveUp())

export const kept = (page: Page, rig: RelayRig) =>
  page.evaluate((ready) => (globalThis as unknown as Rigged).relayKept(ready), rig.ready)

/** The page starts its kept copy of the account's log over, its keys kept. */
export const startOver = (page: Page, rig: RelayRig) =>
  page.evaluate((ready) => (globalThis as unknown as Rigged).relayStartOver(ready), rig.ready)

/** `why` with what the page knows of its enrolment: where it stands, the locks it holds and waits
 *  for (one request per device), and all it said and asked. */
async function unmet(page: Page, why: string, cause?: unknown): Promise<Error> {
  const known = await page
    .evaluate(async () => {
      const at = (globalThis as unknown as Rigged).relayEnrolment
      const late = new Promise((done) => setTimeout(() => done('no answer'), 2000))
      return JSON.stringify({ at, locks: await Promise.race([navigator.locks.query(), late]) })
    })
    .catch((error: unknown) => `not read: ${String(error)}`)
  return new Error(`${why}\nthe page's enrolment: ${known}\nthe page:\n${toldBy(page)}`, { cause })
}

/** The page's enrolment ended or failed, whichever way. */
const over = (page: Page): Promise<unknown> =>
  page.waitForFunction(
    () => {
      const at = (globalThis as unknown as Rigged).relayEnrolment
      return at.ended !== null || at.failed !== null
    },
    undefined,
    { timeout: 0 },
  )

/** The machine's requests once it lists one ready to approve, as a person viewing them does. */
export async function listed(page: Page, rig: RelayRig): Promise<unknown[]> {
  const asked = rig.ask({ requests: {} }).then(
    (said) => (said['requests'] as { requests: unknown[] }).requests,
    async (error: unknown) => {
      throw await unmet(page, String(error), error)
    },
  )
  let settled = false
  void asked.then(
    () => (settled = true),
    () => (settled = true),
  )
  // An enrolment that is over before the machine lists it is said at once, not waited out.
  const early = over(page).then(
    async () => {
      if (!settled) throw await unmet(page, 'the enrolment was over before it was listed')
      return asked
    },
    () => asked,
  )
  return Promise.race([asked, early])
}

/** The page asks to join, and the machine lists its request. */
export async function requested(page: Page, rig: RelayRig): Promise<unknown[]> {
  await startEnrolment(page, rig)
  return listed(page, rig)
}

/** The code once the page shows it. */
export async function shownCode(page: Page): Promise<string> {
  await page.waitForFunction(() => {
    const at = (globalThis as unknown as Rigged).relayEnrolment
    return at.code !== null || at.ended !== null || at.failed !== null
  })
  const { code } = await enrolment(page)
  if (code === null) throw await unmet(page, 'the enrolment was over before its code was shown')
  return code
}

/** How the enrolment ended, once it did. */
export async function ended(page: Page): Promise<Enrolment> {
  await page.waitForFunction(() => {
    const seen = (globalThis as unknown as Rigged).relayEnrolment
    return seen.ended !== null || seen.failed !== null
  })
  return enrolment(page)
}
