/**
 * A test page's enrolment at the rig (`relay-rig.ts`): started, its code read, its end awaited,
 * what it kept read back, and given up as a person would.
 */
import type { Page } from '@playwright/test'

import type { RelayRig } from './relay-rig.ts'

export type Enrolment = { code: string | null; ended: string | null; failed: string | null }

type Rigged = {
  relayEnroll: (ready: unknown) => void
  relayEnrolment: Enrolment
  relayGiveUp: () => void
  relayKept: (ready: unknown) => Promise<Record<string, unknown> | null>
  relayStartOver: (ready: unknown) => Promise<void>
}

export const enrolment = (page: Page) =>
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

/** The code once the page shows it. */
export async function shownCode(page: Page): Promise<string> {
  await page.waitForFunction(() => (globalThis as unknown as Rigged).relayEnrolment.code !== null)
  return (await enrolment(page)).code ?? ''
}

/** How the enrolment ended, once it did. */
export async function ended(page: Page): Promise<Enrolment> {
  await page.waitForFunction(() => {
    const seen = (globalThis as unknown as Rigged).relayEnrolment
    return seen.ended !== null || seen.failed !== null
  })
  return enrolment(page)
}
