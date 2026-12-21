/**
 * TERM-118 E5.4 and TERM-161 in each engine, the transport's part of coming back: a page reads a
 * project's tasks, the relay drops every socket, the machine changes one and deletes another
 * while the page is away, and the list read again on the new connection says both. A change the
 * page sent as the relay dropped is done at most once: sent again under the same operation, the
 * machine's receipt answers it.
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

type Work = { workId: string; revision: number; title: string }
type Rigged = {
  relayOpen: (ready: unknown) => Promise<boolean>
  relayHeld: () => Promise<{ ended: string | null; answers: boolean }>
  relayAsk: (
    method: string,
    params: unknown,
  ) => Promise<{ result?: Record<string, unknown>; error?: unknown }>
}

const ask = (page: Page, method: string, params: unknown) =>
  page.evaluate(([m, p]) => (globalThis as unknown as Rigged).relayAsk(m, p), [
    method,
    params,
  ] as const)

const local = async (command: Record<string, unknown>) => {
  const [name] = Object.keys(command)
  return (await rig.ask(command))[name ?? ''] as Record<string, unknown>
}

const open = (page: Page) =>
  page.evaluate((ready) => (globalThis as unknown as Rigged).relayOpen(ready), rig.ready)

/** Waits until the kept connection says it ended. */
const endedNow = (page: Page) =>
  page.waitForFunction(() =>
    (globalThis as unknown as Rigged).relayHeld().then((held) => held.ended !== null),
  )

test('work changed while the page was away is in the list read again', async ({ page }) => {
  await withRelay(page)
  await startEnrolment(page, rig)
  await rig.ask({ requests: {} })
  await rig.ask({ approve: await shownCode(page) })
  expect(await ended(page)).toMatchObject({ ended: 'joined' })
  const root = ((await local({ openProject: 'alpha' }))['project'] as { path: string }).path
  const kept = (await local({ createWork: { root: 'alpha', title: 'Fix the login' } }))[
    'work'
  ] as Work
  const dropped = (await local({ createWork: { root: 'alpha', title: 'Old idea' } }))[
    'work'
  ] as Work

  expect(await open(page)).toBe(true)
  const before = (await ask(page, '_ai.localix/work/list', { root })).result
  expect(before?.['work']).toHaveLength(2)

  await rig.ask({ dropAll: 1012 })
  await endedNow(page)
  await local({ updateWork: { workId: kept.workId, revision: 1, title: 'Fix the login page' } })
  await local({
    call: {
      method: '_ai.localix/work/delete',
      params: { operationId: 'rig-delete', workId: dropped.workId, revision: 1 },
    },
  })
  await rig.ask({ waitLinked: {} })

  expect(await open(page)).toBe(true)
  const after = (await ask(page, '_ai.localix/work/list', { root })).result
  expect(after?.['work']).toEqual([
    expect.objectContaining({ workId: kept.workId, revision: 2, title: 'Fix the login page' }),
  ])
})

test('a change in flight as the relay drops is done once, even when sent again', async ({
  page,
}) => {
  await withRelay(page)
  await startEnrolment(page, rig)
  await rig.ask({ requests: {} })
  await rig.ask({ approve: await shownCode(page) })
  expect(await ended(page)).toMatchObject({ ended: 'joined' })
  await local({ openProject: 'alpha' })
  const made = (await local({ createWork: { root: 'alpha', title: 'Fix the login' } }))[
    'work'
  ] as Work
  expect(await open(page)).toBe(true)

  // Sent, and the relay drops at once: it may or may not have reached the machine.
  const sent = page.evaluate(
    ([id]) =>
      (globalThis as unknown as Rigged).relayAsk('_ai.localix/work/update', {
        operationId: 'page-in-flight',
        workId: id,
        revision: 1,
        title: 'Renamed in flight',
      }),
    [made.workId] as const,
  )
  await rig.ask({ dropAll: 1012 })
  await sent
  await rig.ask({ waitLinked: {} })
  expect(await open(page)).toBe(true)
  // Whether it was done is the machine's to say. Sent again on purpose under the same operation,
  // it is done once in all: the receipt answers a change already made.
  const again = await ask(page, '_ai.localix/work/update', {
    operationId: 'page-in-flight',
    workId: made.workId,
    revision: 1,
    title: 'Renamed in flight',
  })
  expect(again.result?.['work']).toMatchObject({ revision: 2, title: 'Renamed in flight' })
  expect((await local({ getWork: made.workId }))['work']).toMatchObject({
    revision: 2,
    title: 'Renamed in flight',
  })
})
