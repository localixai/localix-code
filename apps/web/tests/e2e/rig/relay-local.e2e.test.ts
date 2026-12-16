/**
 * A page on the machine's own computer (localixd `docs/link.md`, "The same stream on this
 * machine"), in each engine: once enrolled in the account, it reaches its machine on the
 * machine's own port with the same `IK` and sealed frames as through the relay, and no ticket or
 * token; `access.log` says it came `via local`. A port where another machine answers, or none
 * listens, is left for the relay in the same attempt, and the SDK never sees the difference.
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

type Connect = {
  localConnect: (ready: unknown, address?: string) => Promise<Record<string, unknown>>
}

const SPOKE = { protocol: 6, sessions: true, projects: true }

async function joined(page: Page): Promise<void> {
  await withRelay(page)
  await startEnrolment(page, rig)
  await rig.ask({ requests: {} })
  await rig.ask({ approve: await shownCode(page) })
  expect(await ended(page)).toMatchObject({ ended: 'joined' })
}

const connections = async (way: string): Promise<number> => {
  const said = await rig.ask({ accessLog: {} })
  const lines = String(said['accessLog']).split('\n')
  return lines.filter((line) => line.includes('"event":"connect"') && line.includes(way)).length
}

test('an enrolled page on the machine reaches it on its own port, with no relay', async ({
  page,
}) => {
  await joined(page)
  const relayed = await connections('"via":"link"')
  const said = await page.evaluate(
    ([ready]) => (globalThis as unknown as Connect).localConnect(ready),
    [rig.ready] as const,
  )
  expect(said).toEqual({ machine: rig.ready.machine, ...SPOKE })
  expect(await connections('"via":"local"')).toBe(1)
  expect(await connections('"via":"link"')).toBe(relayed)
})

test('a port with nothing on it is left for the relay in the same attempt', async ({ page }) => {
  await joined(page)
  const said = await page.evaluate(
    ([ready]) =>
      (globalThis as unknown as Connect).localConnect(ready, 'ws://127.0.0.1:9/v1/local'),
    [rig.ready] as const,
  )
  expect(said).toEqual({ machine: rig.ready.machine, ...SPOKE })
  expect(await connections('"via":"local"')).toBe(0)
  expect(await connections('"via":"link"')).toBeGreaterThan(0)
})
