/**
 * TERM-118 E5.2 in each engine: a page works on its machine's projects through the relay. A
 * local client on the machine opens two projects and makes a task with no chat in one, then
 * goes away; the page sees both projects, the task by `work/list` and `work/get` with its id and
 * revision, the empty one by its folder alone; a change made locally reaches the page as
 * `work/changed`; a change made from the page is what the local client reads; a change from a
 * stale revision is refused as a conflict that carries the task as it is now.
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

type Work = { workId: string; projectId: string; root: string; title: string; revision: number }
type Rigged = {
  relayOpen: (ready: unknown) => Promise<boolean>
  relayAsk: (
    method: string,
    params: unknown,
  ) => Promise<{ result?: Record<string, unknown>; error?: unknown }>
  relayChanges: () => { work: Work }[]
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

test("a page reads, follows and changes its machine's work through the relay", async ({ page }) => {
  await withRelay(page)
  await startEnrolment(page, rig)
  await rig.ask({ requests: {} })
  await rig.ask({ approve: await shownCode(page) })
  expect(await ended(page)).toMatchObject({ ended: 'joined' })

  const alpha = ((await local({ openProject: 'alpha' }))['project'] as { path: string }).path
  const beta = ((await local({ openProject: 'beta' }))['project'] as { path: string }).path
  const made = (await local({ createWork: { root: 'alpha', title: 'Fix the login' } }))[
    'work'
  ] as Work
  await local({ closeLocal: {} })

  await page.evaluate((ready) => (globalThis as unknown as Rigged).relayOpen(ready), rig.ready)
  const projects = (await ask(page, '_ai.localix/projects/list', {})).result?.['projects'] as {
    path: string
    projectId?: string
  }[]
  expect(projects.map((one) => one.path).toSorted()).toEqual([alpha, beta].toSorted())
  // The empty project is there by its folder alone: it has no tasks, so no project id yet.
  expect(projects.find((one) => one.path === beta)).not.toHaveProperty('projectId')
  const listed = (await ask(page, '_ai.localix/work/list', { root: alpha })).result?.[
    'work'
  ] as Work[]
  expect(listed).toEqual([
    expect.objectContaining({ workId: made.workId, revision: 1, title: 'Fix the login' }),
  ])
  expect(
    (await ask(page, '_ai.localix/work/list', { root: beta })).result?.['work'] as Work[],
  ).toEqual([])
  const got = (await ask(page, '_ai.localix/work/get', { workId: made.workId })).result?.[
    'work'
  ] as Work
  expect(got).toMatchObject({ workId: made.workId, projectId: made.projectId, revision: 1 })

  await local({ reopenLocal: {} })
  await local({ updateWork: { workId: made.workId, revision: 1, title: 'Fix the login page' } })
  await page.waitForFunction(() => (globalThis as unknown as Rigged).relayChanges().length > 0)
  const changes = await page.evaluate(() => (globalThis as unknown as Rigged).relayChanges())
  expect(changes.at(-1)?.work).toMatchObject({
    workId: made.workId,
    revision: 2,
    title: 'Fix the login page',
  })

  const changed = await ask(page, '_ai.localix/work/update', {
    operationId: 'page-1',
    workId: made.workId,
    revision: 2,
    title: 'Fixed from the page',
  })
  expect(changed.result?.['work']).toMatchObject({ revision: 3, title: 'Fixed from the page' })
  expect((await local({ getWork: made.workId }))['work']).toMatchObject({
    revision: 3,
    title: 'Fixed from the page',
  })

  const stale = await ask(page, '_ai.localix/work/update', {
    operationId: 'page-2',
    workId: made.workId,
    revision: 2,
    title: 'Too late',
  })
  // The conflict carries the task as it is now, for the page to show.
  expect(stale.error).toMatchObject({
    code: -32013,
    data: { work: { workId: made.workId, revision: 3 } },
  })
  expect((await local({ getWork: made.workId }))['work']).toMatchObject({
    revision: 3,
    title: 'Fixed from the page',
  })
})
