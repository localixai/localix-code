/**
 * TERM-118 E6.5's timings (`bun run bench:relay`): two devices on a real localixd behind the test
 * relay, in Chromium, once per network profile (`bench.ts`): the local one and 50 ms more of
 * round trip. Each series is timed inside the pages, from the intent sent (or the network back)
 * to the page's view holding what it waits for; the page's view is its data, before any screen
 * draws it. With them, the guarantees each series shows: every change sent is held once (the
 * task's revision moves by exactly the changes sent, the last title stands), and after every
 * recovery one terminal runs, not two. The results go to JSON (`BENCH_OUT`).
 */
import type { Browser, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

import type { Profile, Series } from '../../support/bench.ts'
import { PROFILES, sample, series, summary, throughNetwork, written } from '../../support/bench.ts'
import { arm, armed, coldOpen, measure, onlineAt, send } from '../../support/bench-pages.ts'
import { beginTask, change, newTerminal, project, type } from '../../support/handover.ts'
import type { RelayRig } from '../../support/relay-rig.ts'
import { startRig } from '../../support/relay-rig.ts'
import { TEST_PAGE } from '../../support/test-page.ts'
import { withRelay } from '../../support/relay.ts'
import { act, grants, newDevice, onMachine, seen, until, webOpen } from '../../support/web-tasks.ts'

test.describe.configure({ timeout: 1_800_000 })

/** How many tries each series takes; `BENCH_QUICK=1` takes three, to try the bench itself. */
const TRIES =
  process.env['BENCH_QUICK'] === '1'
    ? { open: 3, sync: 3, keys: 3, recovery: 3 }
    : { open: 30, sync: 100, keys: 100, recovery: 30 }

let rig: RelayRig
test.beforeEach(async () => {
  rig = await startRig(TEST_PAGE)
})
test.afterEach(async () => {
  await rig.stop()
})

const pad = (n: number): string => String(n).padStart(3, '0')

/** A and B on the machine through `profile`'s network, a task, and A's terminal shown on both. */
async function scene(browser: Browser, profile: Profile) {
  const a = await newDevice(browser, rig)
  const b = await newDevice(browser, rig)
  await rig.ask({
    access: grants([
      { id: a.id, profile: 'owner', shell: true },
      { id: b.id, profile: 'owner', shell: true },
    ]),
  })
  const netA = await throughNetwork(a.page, profile)
  await throughNetwork(b.page, profile)
  const root = await project(rig)
  await webOpen(a.page, rig)
  await webOpen(b.page, rig)
  const task = await beginTask(a.page, root, 'Bench')
  const terminal = await newTerminal(a.page, root)
  await until(a.page, (now) => now.taskViews[task] !== undefined)
  const link = { kind: 'terminal', terminal }
  await change(a.page, task, { type: 'task.link', add: [link], remove: [] })
  await act(b.page, { type: 'tasks.follow', root, shelf: 'active' })
  await until(b.page, (now) => now.taskViews[task]?.links.length === 1)
  await act(b.page, { type: 'task.openResource', task, link, size: { cols: 80, rows: 24 } })
  await until(b.page, (now) => now.shown?.at === 'running')
  return { a, b, netA, root, task, terminal }
}
type Scene = Awaited<ReturnType<typeof scene>>

/** A new page of A's device each time, its identity kept: the ms to the task held. */
async function opens(at: Scene, profile: Profile, cold: Series) {
  for (let i = 0; i < TRIES.open; i += 1) {
    const page = await at.a.context.newPage()
    await withRelay(page, ['relay', 'web'])
    await throughNetwork(page, profile)
    await sample(cold, i, () => coldOpen(page, rig, at.root, 'Bench'))
    await page.close()
  }
}

/** The connected page follows the project again: the ms to its tasks held. */
async function reopens(page: Page, root: string, again: Series) {
  for (let i = 0; i < TRIES.open; i += 1) {
    await act(page, { type: 'tasks.unfollow', root, shelf: 'active' })
    await until(page, (now) => Object.keys(now.tasks).length === 0)
    const follow = { type: 'tasks.follow', root, shelf: 'active' }
    await sample(again, i, () => measure(page, follow, 'taskTitle', 'Bench'))
  }
}

/** A renames, B waits for the name: the ms from A's send to B's view. */
async function syncs(at: Scene, sync: Series): Promise<number> {
  let sent = 0
  for (let i = 0; i < TRIES.sync; i += 1) {
    const title = `sync-${pad(i)}`
    await arm(at.b.page, 'sync', 'taskTitle', title)
    const revision = (await seen(at.a.page)).tasks[at.task]?.revision ?? 0
    const intent = { type: 'task.rename', operation: `bench-${i}`, task: at.task, title }
    await sample(sync, i, async () => {
      const from = await send(at.a.page, intent)
      return (await armed(at.b.page, 'sync')) - from
    })
    sent += 1
    await until(at.a.page, (now) => (now.tasks[at.task]?.revision ?? 0) > revision)
  }
  return sent
}

/** A types into its terminal: the ms to the frame that shows it; the line is cleared after. */
async function keys(page: Page, input: Series) {
  for (let i = 0; i < TRIES.keys; i += 1) {
    const mark = `k${pad(i)}q`
    const keyed = { type: 'term.keys', keys: [{ type: 'text', text: mark }] }
    await sample(input, i, () => measure(page, keyed, 'screenHas', mark))
    const cleared = { type: 'term.keys', keys: [{ type: 'text', text: '\u0015' }] }
    await measure(page, cleared, 'screenLacks', mark)
  }
}

/** A's network goes while B renames and types; the ms from A's network back to all of it held. */
async function recoveries(at: Scene, recovery: Series): Promise<number> {
  let sent = 0
  for (let i = 0; i < TRIES.recovery; i += 1) {
    at.netA.state.away = true
    await at.a.context.setOffline(true)
    await at.netA.cut()
    await until(at.a.page, (now) => now.phases.at(-1) !== 'ready')
    const title = `away-${pad(i)}`
    await change(at.b.page, at.task, { type: 'task.rename', title })
    sent += 1
    const said = `r${pad(i)}z`
    await type(at.b.page, `echo ${said}`)
    await until(at.b.page, (now) => (now.shown?.text ?? '').includes(`${said}\n`))
    await arm(at.a.page, 'back', 'recovered', `${title}\n${said}\n`)
    at.netA.state.away = false
    await at.a.context.setOffline(false)
    await sample(recovery, i, async () => {
      const met = await armed(at.a.page, 'back')
      const back = await onlineAt(at.a.page)
      if (back === null) throw new Error('the page never heard the network come back')
      return met - back
    })
  }
  return sent
}

for (const profile of PROFILES) {
  test(`relay timings, ${profile.name} network`, async ({ browser }) => {
    const at = await scene(browser, profile)
    const before = (await seen(at.a.page)).tasks[at.task]?.revision ?? 0
    const all = {
      cold: series('coldOpen', 3000),
      again: series('reopen', 500),
      input: series('terminalInput', 150),
      sync: series('taskSync', 300),
      recovery: series('recovery', 5000),
    }
    await opens(at, profile, all.cold)
    await reopens(at.a.page, at.root, all.again)
    const synced = await syncs(at, all.sync)
    await keys(at.a.page, all.input)
    const recovered = await recoveries(at, all.recovery)

    const last = `away-${pad(TRIES.recovery - 1)}`
    await until(at.a.page, (now) => now.tasks[at.task]?.title === last)
    const after = (await seen(at.a.page)).tasks[at.task]?.revision ?? 0
    const listed = await onMachine(rig).call('_ai.localix/terminals/list', {})
    const terminals = (listed['terminals'] as unknown[] | undefined)?.length ?? -1
    const guarantees = {
      changesSent: synced + recovered,
      revisionsMoved: after - before,
      lastTitleHeld: (await seen(at.a.page)).tasks[at.task]?.title === last,
      terminalsAfterRecoveries: terminals,
    }
    const results = Object.values(all).map(summary)
    const path = written(`relay-${profile.name}`, {
      at: new Date().toISOString(),
      profile,
      browser: `chromium ${browser.version()}`,
      platform: `${process.platform} ${process.arch}`,
      client: 'bun build --production',
      daemon: process.env['LOCALIX_RIG_RELEASE'] === '1' ? 'release' : 'debug',
      results,
      guarantees,
    })
    process.stdout.write(
      `bench ${profile.name}: ${path}\n${JSON.stringify({ results, guarantees })}\n`,
    )
    expect(guarantees.revisionsMoved).toBe(guarantees.changesSent)
    expect(guarantees.lastTitleHeld).toBe(true)
    expect(guarantees.terminalsAfterRecoveries).toBe(1)
  })
}
