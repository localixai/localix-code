/**
 * TERM-118 E5.3 in each engine: a page signs in to another account while its stream to the
 * machine of the first is open. The stream ends as an ordinary close (not a trust failure), at
 * the device machine's word; the other account (no machine in it yet) has keys of its own;
 * signing in to the first again checks its log again before the page is a member there.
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

test("another account signed in ends the first one's stream as a close", async ({ page }) => {
  await withRelay(page)
  await startEnrolment(page, rig)
  await rig.ask({ requests: {} })
  await rig.ask({ approve: await shownCode(page) })
  expect(await ended(page)).toMatchObject({ ended: 'joined' })

  const other = 'another-account'
  const otherToken = (await rig.ask({ token: other }))['token'] as string
  const switching = { ...(rig.ready as object), other, otherToken }
  const said = await page.evaluate(
    (given) =>
      (
        globalThis as unknown as { relaySwitch: (s: unknown) => Promise<Record<string, unknown>> }
      ).relaySwitch(given),
    switching,
  )
  expect(said).toMatchObject({
    inFirst: 'member',
    answered: true,
    inOther: 'no_machine',
    ended: { kind: 'closed' },
    afterSwitch: false,
    sameKeys: false,
    back: 'member',
  })
  // Back to the first account, its log was read again before the page stood as a member.
  expect(said['stages']).toEqual(expect.arrayContaining(['3:verifying', '3:member']))
})
