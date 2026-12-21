/**
 * TERM-118 E6.4 in each engine: work handed from one device to another through a real localixd,
 * with no step of its own, since the work is the machine's. Device A begins a task: its chat's
 * turn waits on a question, its branch has a change, its terminal printed something; A goes.
 * Device B, through the relay, opens the same task and carries on from that place: it answers
 * the question once, prompts again, reads the file and the branch's changes, types on in the
 * terminal and renames the task. A back, cold (a new page) or warm (its connection back after
 * being away), sees all of it without asking for anything, and the question answered is gone.
 */
import type { Page, WebSocketRoute } from '@playwright/test'
import { expect, test } from '@playwright/test'

import { withRelay } from '../../support/relay.ts'
import type { RelayRig } from '../../support/relay-rig.ts'
import { startRig } from '../../support/relay-rig.ts'
import { TEST_PAGE } from '../../support/test-page.ts'
import {
  answer,
  BRANCH,
  beginTask,
  change,
  FILE,
  newTerminal,
  project,
  question,
  say,
  says,
  startChat,
  type,
} from '../../support/handover.ts'
import { act, grants, newDevice, read, seen, until, webOpen } from '../../support/web-tasks.ts'

test.describe.configure({ timeout: 240_000 })

let rig: RelayRig
test.beforeEach(async () => {
  rig = await startRig(TEST_PAGE)
})
test.afterEach(async () => {
  await rig.stop()
})

/** A begins: a task with a chat waiting on a question, a file, the branch and a terminal. */
async function begun(page: Page, root: string) {
  await webOpen(page, rig)
  const task = await beginTask(page, root, 'Fix the login')
  const chat = await startChat(page, root, 'permit')
  await question(page, chat)
  const terminal = await newTerminal(page, root)
  await type(page, 'echo handover-mark')
  await until(page, (now) => (now.shown?.text ?? '').includes('handover-mark\n'))
  await change(page, task, { type: 'task.chat', chat })
  const link = { kind: 'terminal', terminal }
  await change(page, task, { type: 'task.link', add: [FILE, BRANCH, link], remove: [] })
  return { task, chat, terminal, link }
}

/** B carries on from where A left: the question, a prompt, the file and branch, the terminal. */
async function carriedOn(page: Page, root: string, work: Awaited<ReturnType<typeof begun>>) {
  const { task, chat, link } = work
  await webOpen(page, rig)
  await act(page, { type: 'tasks.follow', root, shelf: 'active' })
  await until(page, (now) => now.taskViews[task]?.links.length === 3)
  await act(page, { type: 'task.openChat', task })
  const ask = await question(page, chat)
  await answer(page, chat, ask, 'allow')
  await until(
    page,
    (now) => says(now, chat, 'chose allow') && now.sessions[chat]?.asks.length === 0,
  )
  await until(page, (now) => now.sessions[chat]?.turn.state === 'idle')
  await say(page, chat, 'carry on from b')
  await until(page, (now) => says(now, chat, 'carry on from b'))
  const epoch = (await seen(page)).taskStatus?.opened?.epoch ?? 0
  expect(await read(page, task, FILE, epoch)).toEqual({
    at: 'read',
    value: { text: 'first\nsecond\n' },
  })
  expect(await read(page, task, BRANCH, epoch)).toMatchObject({
    at: 'read',
    value: { branch: 'fix/login' },
  })
  await act(page, { type: 'task.openResource', task, link, size: { cols: 80, rows: 24 } })
  await until(page, (now) => (now.shown?.text ?? '').includes('handover-mark'))
  await type(page, 'echo from-b')
  await until(page, (now) => (now.shown?.text ?? '').includes('from-b\n'))
  await change(page, task, { type: 'task.rename', title: 'Fixed from B' })
}

/** What A sees back, whichever way it came back: all of B's work, the question gone. */
async function seesItAll(page: Page, work: Awaited<ReturnType<typeof begun>>) {
  const { task, chat, link } = work
  await until(page, (now) => now.tasks[task]?.title === 'Fixed from B')
  await act(page, { type: 'task.openChat', task })
  await until(
    page,
    (now) =>
      says(now, chat, 'chose allow') &&
      says(now, chat, 'carry on from b') &&
      now.sessions[chat]?.asks.length === 0,
  )
  const texts = (await seen(page)).sessions[chat]?.texts ?? []
  expect(texts.filter((text) => text.includes('chose allow'))).toHaveLength(1)
  await act(page, { type: 'task.openResource', task, link, size: { cols: 80, rows: 24 } })
  await until(page, (now) => (now.shown?.text ?? '').includes('from-b'))
}

test('A closed mid-work, B carries on, a new page of A sees it all', async ({ browser }) => {
  const a = await newDevice(browser, rig)
  const b = await newDevice(browser, rig)
  await rig.ask({
    access: grants([
      { id: a.id, profile: 'owner', shell: true },
      { id: b.id, profile: 'owner', shell: true },
    ]),
  })
  const root = await project(rig)
  const work = await begun(a.page, root)
  await a.page.close()
  await carriedOn(b.page, root, work)

  // Cold: a new page of the same device, nothing in memory.
  const again = await a.context.newPage()
  await withRelay(again, ['relay', 'web'])
  await webOpen(again, rig)
  await act(again, { type: 'tasks.follow', root, shelf: 'active' })
  await seesItAll(again, work)
})

test('A away while B carries on catches up from its cursors when it is back', async ({
  browser,
}) => {
  const a = await newDevice(browser, rig)
  const b = await newDevice(browser, rig)
  await rig.ask({
    access: grants([
      { id: a.id, profile: 'owner', shell: true },
      { id: b.id, profile: 'owner', shell: true },
    ]),
  })
  // A's connections to the machine pass through here, so its going can cut them.
  // While A is away, a socket it opens is closed at once, as with no network.
  const live: { page: WebSocketRoute; server: WebSocketRoute }[] = []
  let away = false
  await a.page.routeWebSocket(/\/v1\/connect\//, async (socket) => {
    if (away) return socket.close({ code: 1012, reason: 'no network' })
    live.push({ page: socket, server: socket.connectToServer() })
  })
  const root = await project(rig)
  const work = await begun(a.page, root)
  await act(a.page, { type: 'task.openChat', task: work.task })
  const phases = (await seen(a.page)).phases.length
  // A's network goes, and its connection with it, on both sides: the page and the relay each
  // see the close.
  away = true
  await a.context.setOffline(true)
  for (const { page, server } of live.splice(0)) {
    await server.close({ code: 1012, reason: 'away' })
    await page.close({ code: 1012, reason: 'away' })
  }
  await until(a.page, (now) => now.phases.length > phases && now.phases.at(-1) !== 'ready')
  await carriedOn(b.page, root, work)
  away = false
  await a.context.setOffline(false)
  await until(
    a.page,
    (now) =>
      now.phases.at(-1) === 'ready' &&
      now.taskStatus?.listings.every((listing) => listing.phase === 'ready') === true,
  )
  await seesItAll(a.page, work)
})
