/**
 * TERM-118 E6.4's edges in each engine, two real devices on a real localixd: both answer one
 * question at once and the first answer is the one taken; A goes before its turn asks, and B finds
 * the question; B may only read, so it sees the work and its turn waiting but not the question,
 * and an answer or a change it sends anyway is refused, the question left for one who may; a task
 * with no chat is handed on the same; and projects named alike on two machines never meet.
 */
import { expect, test } from '@playwright/test'

import type { RelayRig } from '../../support/relay-rig.ts'
import { startRig } from '../../support/relay-rig.ts'
import { TEST_PAGE } from '../../support/test-page.ts'
import {
  answer,
  beginTask,
  change,
  FILE,
  project,
  question,
  say,
  says,
  startChat,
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

/** Two devices of the account, A an owner and B with `profile`, each on the machine. */
async function twoDevices(browser: Parameters<typeof newDevice>[0], profile = 'owner') {
  const a = await newDevice(browser, rig)
  const b = await newDevice(browser, rig)
  await rig.ask({
    access: grants([
      { id: a.id, profile: 'owner', shell: false },
      { id: b.id, profile, shell: false },
    ]),
  })
  const root = await project(rig)
  await webOpen(a.page, rig)
  await webOpen(b.page, rig)
  return { a, b, root }
}

/** B follows the project and opens the task's chat. */
async function opensChat(page: Parameters<typeof act>[0], root: string, task: string) {
  await act(page, { type: 'tasks.follow', root, shelf: 'active' })
  await until(
    page,
    (now) => now.taskViews[task]?.chat !== null && now.taskViews[task] !== undefined,
  )
  await act(page, { type: 'task.openChat', task })
}

test('both answering one question at once: the first answer is the one taken', async ({
  browser,
}) => {
  const { a, b, root } = await twoDevices(browser)
  const task = await beginTask(a.page, root, 'Answer once')
  const chat = await startChat(a.page, root, 'permit')
  const ask = await question(a.page, chat)
  await change(a.page, task, { type: 'task.chat', chat })
  await opensChat(b.page, root, task)
  await question(b.page, chat)
  await Promise.all([answer(a.page, chat, ask, 'allow'), answer(b.page, chat, ask, 'deny')])
  for (const page of [a.page, b.page]) {
    await until(page, (now) => now.sessions[chat]?.asks.length === 0 && says(now, chat, 'chose '))
  }
  const said =
    (await seen(b.page)).sessions[chat]?.texts.filter((text) => text.includes('chose ')) ?? []
  expect(said).toHaveLength(1)
  expect((await seen(a.page)).sessions[chat]?.texts).toEqual(
    (await seen(b.page)).sessions[chat]?.texts,
  )
})

test('A gone before its turn asks: B finds the question and answers it', async ({ browser }) => {
  const { a, b, root } = await twoDevices(browser)
  const task = await beginTask(a.page, root, 'Asked later')
  const chat = await startChat(a.page, root, 'say hello')
  await until(a.page, (now) => now.sessions[chat]?.turn.state === 'idle')
  await change(a.page, task, { type: 'task.chat', chat })
  await say(a.page, chat, 'permit')
  await a.page.close()
  await opensChat(b.page, root, task)
  const ask = await question(b.page, chat)
  await answer(b.page, chat, ask, 'allow')
  await until(
    b.page,
    (now) => says(now, chat, 'chose allow') && now.sessions[chat]?.asks.length === 0,
  )
})

test('B that may only read sees the work, and its answer and change are refused', async ({
  browser,
}) => {
  const { a, b, root } = await twoDevices(browser, 'viewer')
  const task = await beginTask(a.page, root, 'Look only')
  const chat = await startChat(a.page, root, 'permit')
  const ask = await question(a.page, chat)
  await change(a.page, task, { type: 'task.chat', chat })
  await change(a.page, task, { type: 'task.link', add: [FILE], remove: [] })
  await opensChat(b.page, root, task)
  // B sees the chat and its turn waiting, but not the question: one goes only to who may answer.
  await until(b.page, (now) => now.sessions[chat]?.turn.state === 'waiting')
  expect((await seen(b.page)).sessions[chat]?.asks).toEqual([])
  const epoch = (await seen(b.page)).taskStatus?.opened?.epoch ?? 0
  expect(await read(b.page, task, FILE, epoch)).toMatchObject({ at: 'read' })
  await answer(b.page, chat, ask, 'allow')
  await act(b.page, { type: 'task.rename', operation: 'b-rename', task, title: 'Not mine' })
  await until(b.page, (now) =>
    (now.taskStatus?.problem ?? '').startsWith('The task could not be changed'),
  )
  // The question waits for one who may answer it, and A still can.
  expect((await seen(a.page)).sessions[chat]?.asks).toEqual([ask])
  expect((await seen(b.page)).tasks[task]?.title).toBe('Look only')
  await answer(a.page, chat, ask, 'allow')
  await until(b.page, (now) => says(now, chat, 'chose allow'))
})

test('a task with no chat is handed on the same', async ({ browser }) => {
  const { a, b, root } = await twoDevices(browser)
  const task = await beginTask(a.page, root, 'Notes only')
  await change(a.page, task, { type: 'task.link', add: [FILE], remove: [] })
  await a.page.close()
  await act(b.page, { type: 'tasks.follow', root, shelf: 'active' })
  await until(b.page, (now) => now.taskViews[task]?.links.length === 1)
  await act(b.page, { type: 'task.open', task })
  await until(b.page, (now) => now.taskStatus?.opened?.task === task)
  const epoch = (await seen(b.page)).taskStatus?.opened?.epoch ?? 0
  expect(await read(b.page, task, FILE, epoch)).toEqual({
    at: 'read',
    value: { text: 'first\nsecond\n' },
  })
  expect(Object.keys((await seen(b.page)).sessions)).toEqual([])
})

test('projects named alike on two machines never meet', async ({ browser }) => {
  const { a, root } = await twoDevices(browser)
  const second = (await rig.ask({ addMachine: {} }))['addMachine'] as string
  const other = (await rig.ask({ secondFolder: 'alpha' }))['secondFolder'] as string
  await webOpen(a.page, rig, second)
  const here = await beginTask(a.page, root, 'On the first')
  await act(a.page, { type: 'tasks.follow', root: other, shelf: 'active' }, second)
  await act(
    a.page,
    { type: 'task.create', operation: 'second-1', root: other, title: 'On the second', chat: null },
    second,
  )
  await until(
    a.page,
    (now) => Object.values(now.tasks).some((t) => t.title === 'On the second'),
    second,
  )
  expect(Object.values((await seen(a.page)).tasks).map((t) => t.title)).toEqual(['On the first'])
  expect(Object.values((await seen(a.page, second)).tasks).map((t) => t.title)).toEqual([
    'On the second',
  ])
  await change(a.page, here, { type: 'task.rename', title: 'Renamed on the first' })
  expect(Object.values((await seen(a.page, second)).tasks).map((t) => t.title)).toEqual([
    'On the second',
  ])
})
