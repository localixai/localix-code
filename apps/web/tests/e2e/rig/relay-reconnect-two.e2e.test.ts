/**
 * TERM-118 E5.4 in each engine, two machines through the web's own host: a relay that drops
 * every socket takes both down, and each comes back on its own. The first is removed from the
 * account's log (by the second) while both are away: it stops for good, and the second still
 * reconnects, catches its list up and is ready, as if the first were not there.
 */
import type { Page } from '@playwright/test'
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

type Seen = { phases: string[]; problems: (string | null)[]; recovering: boolean[]; listed: number }
type Web = {
  webOpen: (aimed: unknown) => boolean
  webSeen: (machine?: string) => Seen | null
}

const seen = (page: Page, machine: string) =>
  page.evaluate((one) => (globalThis as unknown as Web).webSeen(one), machine)

/** Waits until `machine`'s last phase said is `phase`, after at least `after` phases. */
const reaches = (page: Page, machine: string, phase: string, after = 0) =>
  page.waitForFunction(
    ([one, want, from]) => {
      const now = (globalThis as unknown as Web).webSeen(one)
      return now !== null && now.phases.length > from && now.phases.at(-1) === want
    },
    [machine, phase, after] as const,
    { timeout: 60_000 },
  )

/** Waits until `machine`'s list was answered at least `count` times. */
const listed = (page: Page, machine: string, count: number) =>
  page.waitForFunction(
    ([one, least]) => ((globalThis as unknown as Web).webSeen(one)?.listed ?? 0) >= least,
    [machine, count] as const,
    { timeout: 60_000 },
  )

test('two machines come back from a drop each on its own; one removed meanwhile stops alone', async ({
  page,
}) => {
  const first = (rig.ready as { machine: string }).machine
  const second = (await rig.ask({ addMachine: {} }))['addMachine'] as string
  await withRelay(page, ['relay', 'web'])
  await startEnrolment(page, rig)
  await rig.ask({ requests: {} })
  await rig.ask({ approve: await shownCode(page) })
  expect(await ended(page)).toMatchObject({ ended: 'joined' })
  for (const machine of [first, second]) {
    await page.evaluate((aimed) => (globalThis as unknown as Web).webOpen(aimed), {
      ...(rig.ready as object),
      to: machine,
    })
    await reaches(page, machine, 'ready')
    await listed(page, machine, 1)
  }
  const before = {
    first: (await seen(page, first))?.phases.length ?? 0,
    second: (await seen(page, second))?.phases.length ?? 0,
    listed: (await seen(page, second))?.listed ?? 0,
  }

  await rig.ask({ dropAll: 1012 })
  const removed = (await rig.ask({ second: ['devices', 'remove', first] }))['second'] as {
    code: number
  }
  expect(removed.code).toBe(0)

  await reaches(page, first, 'failed', before.first)
  await reaches(page, second, 'ready', before.second)
  await listed(page, second, before.listed + 1)
  const one = await seen(page, first)
  const two = await seen(page, second)
  expect(one?.problems.at(-1)).toBe('This device can no longer reach the machine')
  expect(two?.phases).not.toContain('failed')
  expect(two?.problems.at(-1)).toBeNull()
  expect(two?.recovering.at(-1)).toBe(false)
})
