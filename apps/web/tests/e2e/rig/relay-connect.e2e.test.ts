/**
 * TERM-118's checkpoint E4 in each engine: a page that enrolled reaches its machine through the
 * relay with `IK` to the Noise key its own checked log holds, and the localixd SDK speaks
 * over it unchanged: one `initialize` (inside the handshake), the machine's id in its answer, then
 * `session/list` and `_ai.localix/projects/list` answered through sealed frames.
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

type Connect = { relayConnect: (ready: unknown) => Promise<Record<string, unknown>> }

test('an enrolled page speaks to its machine through the relay with the SDK', async ({ page }) => {
  await withRelay(page)
  await startEnrolment(page, rig)
  await rig.ask({ requests: {} })
  await rig.ask({ approve: await shownCode(page) })
  expect(await ended(page)).toMatchObject({ ended: 'joined' })
  const said = await page.evaluate(
    (ready) => (globalThis as unknown as Connect).relayConnect(ready),
    rig.ready,
  )
  expect(said).toEqual({ machine: rig.ready.machine, protocol: 5, sessions: true, projects: true })
})
