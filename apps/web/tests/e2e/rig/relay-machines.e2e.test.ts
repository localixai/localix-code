/**
 * TERM-118 E5.3 in each engine, with the rig's second machine: a page holds streams to two
 * machines of its account at once; when the first is removed from the log (by the second), only
 * its stream ends, with the kind `trust`, the second's keeps answering without a new connection,
 * and a new connection to the removed one is refused.
 */
import { expect, test } from '@playwright/test'

import { ended, shownCode, startEnrolment } from '../../support/enrolment.ts'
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
  relayOpen: (aimed: unknown) => Promise<boolean>
  relayHeld: (to?: string) => Promise<HeldState>
  relayRefused: (aimed: unknown) => Promise<string>
}

test('removing one machine ends only its stream; the other keeps answering', async ({ page }) => {
  const first = (rig.ready as { machine: string }).machine
  const second = (await rig.ask({ addMachine: {} }))['addMachine'] as string
  await withRelay(page)
  await startEnrolment(page, rig)
  await rig.ask({ requests: {} })
  await rig.ask({ approve: await shownCode(page) })
  expect(await ended(page)).toMatchObject({ ended: 'joined' })

  const toSecond = { ...(rig.ready as object), to: second }
  expect(
    await page.evaluate((ready) => (globalThis as unknown as Rigged).relayOpen(ready), rig.ready),
  ).toBe(true)
  expect(
    await page.evaluate((aimed) => (globalThis as unknown as Rigged).relayOpen(aimed), toSecond),
  ).toBe(true)
  const held = (to: string) =>
    page.evaluate((machine) => (globalThis as unknown as Rigged).relayHeld(machine), to)
  expect(await held(first)).toEqual({ ended: null, answers: true })
  expect(await held(second)).toEqual({ ended: null, answers: true })

  const removed = (await rig.ask({ second: ['devices', 'remove', first] }))['second'] as {
    code: number
  }
  expect(removed.code).toBe(0)
  await page.waitForFunction(
    (machine) =>
      (globalThis as unknown as Rigged).relayHeld(machine).then((now) => now.ended !== null),
    first,
  )
  const gone = await held(first)
  expect(gone.answers).toBe(false)
  expect(await held(second)).toEqual({ ended: null, answers: true })

  // Whatever code the stream's end carried, the next attempt checks the log and stops there.
  const refused = await page.evaluate(
    (ready) => (globalThis as unknown as Rigged).relayRefused(ready),
    rig.ready,
  )
  expect(refused).toContain('trust')
  expect(await held(second)).toEqual({ ended: null, answers: true })
})
