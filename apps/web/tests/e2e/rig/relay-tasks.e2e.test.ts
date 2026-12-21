/**
 * TERM-118 E6.1–E6.2 in each engine, through the web's own host (`apps/web`, the runtime's page
 * client and the real core on the relay's transport) against a real localixd: a project's tasks
 * followed and shown, a change made on the machine itself told to the page at once, a task the
 * page makes, renames and deletes, and a change made while the relay was down caught up from
 * the core's cursor once the page is back, with nothing left pending.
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

type Held = Record<string, { title: string; revision: number }>
type Status = { listings: { phase: string }[]; pending: unknown[]; problem: string | null }
type Web = {
  webOpen: (rig: unknown) => boolean
  webSeen: () => {
    phases: string[]
    recovering: boolean[]
    tasks: Held
    taskStatus: Status | null
  } | null
  webAct: (intent: unknown) => void
}
type Work = { workId: string; revision: number; title: string }

const local = async (command: Record<string, unknown>) => {
  const [name] = Object.keys(command)
  return (await rig.ask(command))[name ?? ''] as Record<string, unknown>
}

const act = (page: Page, intent: Record<string, unknown>) =>
  page.evaluate((given) => (globalThis as unknown as Web).webAct(given), intent)

/** Waits until the page holds a task titled `title` at `revision`, and nothing is pending. */
const holds = (page: Page, title: string, revision: number) =>
  page.waitForFunction(
    ([want, at]) => {
      const seen = (globalThis as unknown as Web).webSeen()
      const settled = (seen?.taskStatus?.pending.length ?? 1) === 0
      const found = Object.values(seen?.tasks ?? {}).some(
        (task) => task.title === want && task.revision === at,
      )
      return (
        settled &&
        found &&
        seen?.taskStatus?.listings.every((listing) => listing.phase === 'ready') === true
      )
    },
    [title, revision] as const,
    { timeout: 60_000 },
  )

const heldOf = async (page: Page): Promise<Held> =>
  (await page.evaluate(() => (globalThis as unknown as Web).webSeen()?.tasks)) ?? {}

async function joinedAndFollowing(page: Page): Promise<{ root: string; made: Work }> {
  await withRelay(page, ['relay', 'web'])
  await startEnrolment(page, rig)
  await rig.ask({ requests: {} })
  await rig.ask({ approve: await shownCode(page) })
  expect(await ended(page)).toMatchObject({ ended: 'joined' })
  const root = ((await local({ openProject: 'alpha' }))['project'] as { path: string }).path
  const made = (await local({ createWork: { root: 'alpha', title: 'Fix the login' } }))[
    'work'
  ] as Work
  await page.evaluate((ready) => (globalThis as unknown as Web).webOpen(ready), rig.ready)
  await act(page, { type: 'tasks.follow', root, shelf: 'active' })
  await holds(page, 'Fix the login', 1)
  return { root, made }
}

test('a project’s tasks are followed, and a change on the machine shows at once', async ({
  page,
}) => {
  const { made } = await joinedAndFollowing(page)
  await local({ updateWork: { workId: made.workId, revision: 1, title: 'Fix the login page' } })
  await holds(page, 'Fix the login page', 2)
})

test('a task the page makes, renames and deletes', async ({ page }) => {
  const { root } = await joinedAndFollowing(page)
  await act(page, { type: 'task.create', operation: 'web-1', root, title: 'Review', chat: null })
  await holds(page, 'Review', 1)
  const id = Object.entries(await heldOf(page)).find(([, task]) => task.title === 'Review')?.[0]
  await act(page, { type: 'task.rename', operation: 'web-2', task: id, title: 'Review the diff' })
  await holds(page, 'Review the diff', 2)
  // The machine has it as the page left it.
  expect((await local({ getWork: id }))['work']).toMatchObject({ title: 'Review the diff' })
  await act(page, { type: 'task.delete', operation: 'web-3', task: id })
  await page.waitForFunction(
    (gone) => !((gone ?? '') in ((globalThis as unknown as Web).webSeen()?.tasks ?? {})),
    id,
  )
  expect(Object.values(await heldOf(page)).map((task) => task.title)).toEqual(['Fix the login'])
})

test('a change made while the relay was down is caught up from the cursor', async ({ page }) => {
  const { made } = await joinedAndFollowing(page)
  const before = (await page.evaluate(() => (globalThis as unknown as Web).webSeen()))?.phases
    .length
  await rig.ask({ dropAll: 1012 })
  await local({ updateWork: { workId: made.workId, revision: 1, title: 'Changed while away' } })
  await page.waitForFunction(
    (from) => {
      const seen = (globalThis as unknown as Web).webSeen()
      return (seen?.phases.length ?? 0) > (from ?? 0) && seen?.phases.at(-1) === 'ready'
    },
    before,
    { timeout: 60_000 },
  )
  await holds(page, 'Changed while away', 2)
  expect(Object.keys(await heldOf(page))).toEqual([made.workId])
})
