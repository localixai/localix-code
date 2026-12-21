/**
 * TERM-118 E5.4 in each engine, through the web's own host (`apps/web`, the runtime's page client
 * on the relay's transport): a relay that drops every socket is reconnected to without a person,
 * the core says it is recovering until it caught up and then is ready; a page removed while it
 * was away stops for good, tried no more; a token the relay refused waits for a fresh one, and
 * connects once it comes; a stream gone dead with no close (a phone's browser put to sleep) is
 * found when the page is shown again and made anew, the list read again, with no reload.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

import { ended, kept, shownCode, startEnrolment } from '../../support/enrolment.ts'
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
  // A failure is read with what the machine logged of it.
  const info = test.info()
  if (info.status !== info.expectedStatus) {
    const logged = (await rig.ask({ logged: {} }))['logged']
    const lines = typeof logged === 'string' ? logged.split('\n') : []
    const said = lines.filter((line) => /warn|error/i.test(line))
    await info.attach('serve-warnings', { body: said.slice(-60).join('\n') })
  }
  await rig.stop()
})

type Seen = {
  phases: string[]
  problems: (string | null)[]
  recovering: boolean[]
  listed: number
}
type Web = {
  webOpen: (rig: unknown) => boolean
  webSeen: () => Seen | null
  webToken: (token: string) => void
}

const seen = (page: Page) => page.evaluate(() => (globalThis as unknown as Web).webSeen())

/** Waits until the machine's last phase said is `phase`, after at least `after` phases. */
const reaches = (page: Page, phase: string, after = 0) =>
  page.waitForFunction(
    ([want, from]) => {
      const now = (globalThis as unknown as Web).webSeen()
      return now !== null && now.phases.length > from && now.phases.at(-1) === want
    },
    [phase, after] as const,
    { timeout: 60_000 },
  )

async function joinedAndOpen(page: Page): Promise<void> {
  await withRelay(page, ['relay', 'web'])
  await startEnrolment(page, rig)
  await rig.ask({ requests: {} })
  await rig.ask({ approve: await shownCode(page) })
  expect(await ended(page)).toMatchObject({ ended: 'joined' })
  await page.evaluate((ready) => (globalThis as unknown as Web).webOpen(ready), rig.ready)
  await reaches(page, 'ready')
}

test('a relay that drops everything is reconnected to, and the list caught up', async ({
  page,
}) => {
  await joinedAndOpen(page)
  // The list answered once, so the page holds its cursor to catch up from.
  await page.waitForFunction(() => ((globalThis as unknown as Web).webSeen()?.listed ?? 0) > 0)
  const before = (await seen(page))?.phases.length ?? 0
  await rig.ask({ dropAll: 1012 })
  await reaches(page, 'ready', before)
  // Back, it says it is catching up until the list's catch-up is answered.
  await page.waitForFunction(() => {
    const flags = (globalThis as unknown as Web).webSeen()?.recovering ?? []
    return flags.length >= 3 && flags.at(-1) === false
  })
  const after = await seen(page)
  expect(after?.phases.slice(before - 1)).toEqual(
    expect.arrayContaining(['ready', 'stopped', 'starting', 'ready']),
  )
  expect(after?.problems).toContain('The connection to the machine dropped; connecting again')
  expect(after?.recovering).toEqual([false, true, false])
  // A connection that closed before it answered is never shown as a daemon to update.
  expect(after?.phases).not.toContain('failed')
})

test('a page removed while the relay was down stops, and tries no more', async ({ page }) => {
  await joinedAndOpen(page)
  const { id } = (await kept(page, rig)) as { id: string }
  await rig.ask({ dropAll: 1012 })
  await rig.ask({ remove: id })
  await reaches(page, 'failed')
  const stopped = await seen(page)
  expect(stopped?.problems.at(-1)).toBe('This device can no longer reach the machine')
  // Nothing more comes of it by itself.
  await page.waitForTimeout(3000)
  expect((await seen(page))?.phases).toEqual(stopped?.phases)
})

test('a token the relay refused waits for a fresh one, then connects', async ({ page }) => {
  await joinedAndOpen(page)
  const before = (await seen(page))?.phases.length ?? 0
  await rig.ask({ dropAll: 4401 })
  await page.waitForFunction(
    () =>
      (globalThis as unknown as Web).webSeen()?.problems.at(-1)?.startsWith('Refreshing') === true,
  )
  await page.waitForTimeout(2000)
  expect((await seen(page))?.phases.at(-1)).toBe('stopped')
  const fresh = (await rig.ask({ token: {} }))['token'] as string
  await page.evaluate((token) => (globalThis as unknown as Web).webToken(token), fresh)
  await reaches(page, 'ready', before)
})

/** The page's view of itself: hidden, then shown again, as a person leaves the browser and comes
 *  back to it. */
const showing = (page: Page, state: 'hidden' | 'visible') =>
  page.evaluate((now) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => now })
    document.dispatchEvent(new Event('visibilitychange'))
  }, state)

const hiddenThenShown = async (page: Page) => {
  await showing(page, 'hidden')
  await showing(page, 'visible')
}

test('a stream gone dead with no close is made anew once the page is shown again', async ({
  page,
}) => {
  // Every stream to the machine passes here; one gone dead passes nothing more either way and
  // closes nothing, as a phone's sleeping network does. A stream made after it passes again.
  const open: { dead: boolean }[] = []
  await page.routeWebSocket(/\/v1\/connect\//, (socket) => {
    const relay = socket.connectToServer()
    const stream = { dead: false }
    open.push(stream)
    socket.onMessage((message) => {
      if (!stream.dead) relay.send(message)
    })
    relay.onMessage((message) => {
      if (!stream.dead) socket.send(message)
    })
  })
  await joinedAndOpen(page)
  await page.waitForFunction(() => ((globalThis as unknown as Web).webSeen()?.listed ?? 0) > 0)
  const before = await seen(page)
  for (const stream of open) stream.dead = true
  await hiddenThenShown(page)
  await reaches(page, 'ready', before?.phases.length ?? 0)
  await page.waitForFunction(
    (listed) => ((globalThis as unknown as Web).webSeen()?.listed ?? 0) > listed,
    before?.listed ?? 0,
  )
})

test('a stream that answers when doubted is left as it is', async ({ page }) => {
  await joinedAndOpen(page)
  const before = await seen(page)
  await hiddenThenShown(page)
  await page.waitForTimeout(10_000)
  expect((await seen(page))?.phases).toEqual(before?.phases)
})
