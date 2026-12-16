/**
 * A page's device and its role on the machine: a device of the account the machine gave no role
 * connects (its link and its handshake hold), and every call that needs a capability is refused
 * with the reason `no-role`, which the page says as "Not allowed yet"; given a role afterwards by
 * a device that manages devices (`_ai.localix/devices/set`), the same connection works at once,
 * with no reload: the machine tells it its new grant (`access/changed`).
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import { ended, kept, shownCode, startEnrolment } from '../../support/enrolment.ts'
import type { RelayRig } from '../../support/relay-rig.ts'
import { startRig } from '../../support/relay-rig.ts'
import { withRelay } from '../../support/relay.ts'
import { TEST_PAGE } from '../../support/test-page.ts'
import { webOpen } from '../../support/web-tasks.ts'

test.describe.configure({ timeout: 180_000 })

let rig: RelayRig
test.beforeEach(async () => {
  rig = await startRig(TEST_PAGE)
})
test.afterEach(async () => {
  await rig.stop()
})

type Web = { webRequest: (method: string, params: unknown) => Promise<unknown> }

/** The page's device joins the account and the machine gives it no role: its id. */
async function joinedWithNoRole(page: Page): Promise<string> {
  await withRelay(page, ['relay', 'web'])
  await startEnrolment(page, rig)
  await rig.ask({ requests: {} })
  const approved = (await rig.ask({ approve: await shownCode(page), role: null }))['approve'] as {
    code: number
  }
  expect(approved.code).toBe(0)
  expect(await ended(page)).toMatchObject({ ended: 'joined' })
  return ((await kept(page, rig)) as { id: string }).id
}

/** `session/list` from the page's host: answered, or the words it was refused with. */
const listed = (page: Page): Promise<{ answered: boolean; refused: string | null }> =>
  page.evaluate(async () => {
    try {
      await (globalThis as unknown as Web).webRequest('session/list', {})
      return { answered: true, refused: null }
    } catch (error) {
      return { answered: false, refused: String(error) }
    }
  })

test('a page the machine gave no role reaches it and is refused its work as not allowed yet', async ({
  page,
}) => {
  const id = await joinedWithNoRole(page)
  await webOpen(page, rig)
  const asked = await listed(page)
  expect(asked.answered).toBe(false)
  expect(asked.refused).toContain('no role on this machine yet')
  const devices = (await rig.ask({
    call: { method: '_ai.localix/devices/list', params: {} },
  })) as { call: { devices: { id: string; profile: string | null }[] } }
  const row = devices.call.devices.find((device) => device.id === id)
  expect(row, `${id} in ${JSON.stringify(devices)}`).toBeDefined()
  expect(row?.profile).toBeNull()
})

test('a page given a role afterwards works on the same connection, with no reload', async ({
  page,
}) => {
  const id = await joinedWithNoRole(page)
  await webOpen(page, rig)
  expect((await listed(page)).answered).toBe(false)
  const set = (await rig.ask({
    call: { method: '_ai.localix/devices/set', params: { device: id, profile: 'work' } },
  })) as { call: { error?: unknown } }
  expect(set.call.error).toBeUndefined()
  await expect.poll(async () => (await listed(page)).answered, { timeout: 30_000 }).toBe(true)
})
