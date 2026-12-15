/**
 * A bench's hands on the web's host in a page (`apps/web/tests/support/web-entry.ts`): an intent
 * sent and the ms until a condition on the page's view holds, a wait armed before another page
 * acts and read after, the moment the network came back, and a cold open timed from the host made
 * to the task held. Every moment is the page's own.
 */
import type { Page } from '@playwright/test'

import type { RelayRig } from './relay-rig.ts'

type Condition = 'taskTitle' | 'screenHas' | 'screenLacks' | 'recovered'

interface Bench {
  webMeasure: (intent: unknown, condition: Condition, word: string) => Promise<number>
  webSend: (intent: unknown) => number
  webArm: (name: string, condition: Condition, word: string) => void
  webArmed: (name: string) => Promise<number> | null
  webOnlineAt: () => number | null
  webColdOpen: (rig: unknown, root: string, title: string) => Promise<number>
}

/** Ms from `intent` sent to `condition` holding of `word`. */
export const measure = (page: Page, intent: unknown, condition: Condition, word: string) =>
  page.evaluate(([i, c, w]) => (globalThis as unknown as Bench).webMeasure(i, c, w), [
    intent,
    condition,
    word,
  ] as const)

/** Sends `intent`; the moment it went. */
export const send = (page: Page, intent: unknown) =>
  page.evaluate((i) => (globalThis as unknown as Bench).webSend(i), intent)

/** A wait named `name`, armed now so it is waiting before another page acts. */
export const arm = (page: Page, name: string, condition: Condition, word: string) =>
  page.evaluate(([n, c, w]) => (globalThis as unknown as Bench).webArm(n, c, w), [
    name,
    condition,
    word,
  ] as const)

/** The moment the wait `name` was met. */
export const armed = (page: Page, name: string) =>
  page.evaluate(async (n) => {
    const wait = (globalThis as unknown as Bench).webArmed(n)
    if (wait === null) throw new Error(`no wait named ${n}`)
    return wait
  }, name)

/** When the page last heard the network come back. */
export const onlineAt = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as Bench).webOnlineAt())

/** Ms from the page's host made for the rig's machine to the task titled `title` held. */
export const coldOpen = (page: Page, rig: RelayRig, root: string, title: string) =>
  page.evaluate(([r, p, t]) => (globalThis as unknown as Bench).webColdOpen(r, p, t), [
    rig.ready,
    root,
    title,
  ] as const)
