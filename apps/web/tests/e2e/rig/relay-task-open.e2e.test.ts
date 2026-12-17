/**
 * TERM-118 E6.3 in each engine, through the web's own host against a real localixd: a task is the
 * place of work. Opened, its chat is resumed and goes on with a prompt, its file is read, its
 * branch's changes are given while that branch is out (and said to be another's when it is not),
 * and a terminal the machine opened is attached to as it runs; opened again, nothing is made
 * twice. A task with no chat is opened and read the same. A read begun for one task and overtaken
 * by another's is stale; a file deleted is missing; a terminal ended shows as ended.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

import { BRANCH, FILE, project } from '../../support/handover.ts'
import type { RelayRig } from '../../support/relay-rig.ts'
import { startRig } from '../../support/relay-rig.ts'
import { TEST_PAGE } from '../../support/test-page.ts'
import {
  act,
  grants,
  joined,
  onMachine,
  read,
  seen,
  until,
  webOpen,
} from '../../support/web-tasks.ts'

test.describe.configure({ timeout: 180_000 })

let rig: RelayRig
test.beforeEach(async () => {
  rig = await startRig(TEST_PAGE)
})
test.afterEach(async () => {
  await rig.stop()
})

/** `access.toml` giving the page's device the owner's profile, with a shell or without. */
const grant = (device: string, shell: boolean) => grants([{ id: device, profile: 'owner', shell }])

/** A project with a branch out and a change on it, a chat and a terminal of the machine's own,
 *  and two tasks: one linking to all of them, one with only the file. */
async function scene(page: Page) {
  const device = await joined(page, rig)
  await rig.ask({ access: grant(device, true) })
  const { local, call } = onMachine(rig)
  const root = await project(rig)
  const chat = (await call('session/new', { cwd: root, mcpServers: [] }))['sessionId'] as string
  const terminal = (
    await call('_ai.localix/terminals/open', {
      source: { kind: 'shell' },
      cwd: root,
      cols: 80,
      rows: 24,
    })
  )['terminalId'] as string
  const made = (await local({ createWork: { root: 'alpha', title: 'Fix the login' } }))['work'] as {
    workId: string
  }
  const TERMINAL = { kind: 'terminal', terminalId: terminal }
  await local({
    updateWork: {
      workId: made.workId,
      revision: 1,
      sessionId: chat,
      addResources: [
        { kind: 'file', path: 'notes.md' },
        { kind: 'gitBranch', branch: 'fix/login' },
        TERMINAL,
      ],
    },
  })
  const plain = (await local({ createWork: { root: 'alpha', title: 'Read the notes' } }))[
    'work'
  ] as {
    workId: string
  }
  await local({
    updateWork: {
      workId: plain.workId,
      revision: 1,
      addResources: [{ kind: 'file', path: 'notes.md' }],
    },
  })
  await webOpen(page, rig)
  await act(page, { type: 'tasks.follow', root, shelf: 'active' })
  // Both tasks as made, and the terminal's link seen: the shell's grant has reached the daemon.
  await until(
    page,
    (now) =>
      Object.keys(now.tasks).length === 2 &&
      Object.values(now.tasks).every((one) => one.revision === 2) &&
      JSON.stringify(now.taskViews).includes(terminal),
  )
  return { root, chat, terminal, task: made.workId, plain: plain.workId, device }
}

const epoch = async (page: Page) => (await seen(page)).taskStatus?.opened?.epoch ?? -1

type InPage = {
  webSeen: () => { taskStatus?: { opened?: { epoch: number } } } | null
  webAct: (intent: unknown) => void
  webRead: (task: string, link: unknown, epoch: number) => Promise<unknown>
}

/**
 * A read of `task`'s file overtaken by `next` opened and read, all begun in one turn of the page
 * before the machine answers either: which comes first is the test's, never the engine's speed.
 */
const overtake = (page: Page, task: string, next: string) =>
  page.evaluate(
    async ([one, other, file]) => {
      const web = globalThis as unknown as InPage
      const at = () => web.webSeen()?.taskStatus?.opened?.epoch ?? -1
      const first = at()
      const overtaken = web.webRead(one, file, first)
      web.webAct({ type: 'task.open', task: other })
      const then = at()
      const later = web.webRead(other, file, then)
      return { first, next: then, overtaken: await overtaken, read: await later }
    },
    [task, next, FILE] as const,
  )

test('a task opened: its chat goes on, its file and branch are read, its terminal attached', async ({
  page,
}) => {
  const { chat, terminal, task } = await scene(page)
  const { call } = onMachine(rig)
  await act(page, { type: 'task.open', task })
  await act(page, { type: 'task.openChat', task })
  await until(page, (now) => now.sessions[chat]?.open === 'live')
  const before = (await seen(page)).sessions[chat]?.items ?? 0
  await act(page, {
    type: 'prompt',
    session: chat,
    key: 'p-1',
    parts: [{ kind: 'text', text: 'Carry on' }],
  })
  await until(page, (now) => (now.sessions[chat]?.items ?? 0) >= before + 2)

  expect(await read(page, task, FILE, await epoch(page))).toEqual({
    at: 'read',
    value: { text: 'first\nsecond\n' },
  })
  const changes = (await read(page, task, BRANCH, await epoch(page))) as {
    at: string
    value: { branch: string; files: { path: string }[] }
  }
  expect(changes.at).toBe('read')
  expect(changes.value.files.map((file) => file.path)).toEqual(['notes.md'])

  const link = { kind: 'terminal', terminal }
  await act(page, { type: 'task.openResource', task, link, size: { cols: 80, rows: 24 } })
  await until(page, (now) => now.shown?.at === 'running' && now.shown.id === terminal)

  // Opened again: nothing is made twice.
  const terminals = await call('_ai.localix/terminals/list', {})
  await act(page, { type: 'task.openChat', task })
  await act(page, { type: 'task.openResource', task, link, size: { cols: 80, rows: 24 } })
  expect(Object.keys((await seen(page)).sessions)).toEqual([chat])
  expect(await call('_ai.localix/terminals/list', {})).toEqual(terminals)
})

test('a task with no chat is opened and read the same', async ({ page }) => {
  const { plain } = await scene(page)
  await act(page, { type: 'task.open', task: plain })
  await until(page, (now) => now.taskStatus?.opened?.task === plain)
  await act(page, { type: 'task.openChat', task: plain })
  await until(page, (now) => now.taskStatus?.problem === 'This task has no chat.')
  expect(Object.keys((await seen(page)).sessions)).toEqual([])
  expect(await read(page, plain, FILE, await epoch(page))).toEqual({
    at: 'read',
    value: { text: 'first\nsecond\n' },
  })
})

test('a read overtaken is stale; a file gone is missing; another branch out is said', async ({
  page,
}) => {
  const { task, plain, terminal } = await scene(page)
  const { call, git } = onMachine(rig)
  await act(page, { type: 'task.open', task })
  const { first, next, overtaken, read: later } = await overtake(page, task, plain)
  expect(next).toBeGreaterThan(first)
  expect(later).toMatchObject({ at: 'read' })
  expect(overtaken).toEqual({ at: 'stale' })

  await act(page, { type: 'task.open', task })
  await git('stash', '-q')
  await git('checkout', '-q', 'main')
  expect(await read(page, task, BRANCH, await epoch(page))).toEqual({
    at: 'failed',
    problem: 'branch_mismatch',
    current: 'main',
  })
  await git('rm', '-q', 'notes.md')
  expect(await read(page, task, FILE, await epoch(page))).toEqual({
    at: 'failed',
    problem: 'missing',
  })

  await call('_ai.localix/terminals/close', { terminalId: terminal })
  await act(page, {
    type: 'task.openResource',
    task,
    link: { kind: 'terminal', terminal },
    size: null,
  })
  // Closed by a client, a terminal goes quietly: the pane that had just opened it is let go, or
  // its attach is refused where the terminal was gone first. It never stays opening or running.
  await until(
    page,
    (now) =>
      now.taskStatus?.opened?.resource?.kind === 'terminal' &&
      (now.shown === null || now.shown.at === 'failed'),
  )
})

test('a grant narrowed closes what was open of the task, and its terminal link goes', async ({
  page,
}) => {
  const { task, terminal, device } = await scene(page)
  const link = { kind: 'terminal', terminal }
  await act(page, { type: 'task.openResource', task, link, size: null })
  await until(page, (now) => now.shown?.at === 'running')
  await rig.ask({ access: grant(device, false) })
  await until(page, (now) => now.taskStatus?.opened === null)
  await until(
    page,
    (now) =>
      Object.keys(now.tasks).length === 2 && !JSON.stringify(now.taskViews).includes(terminal),
  )
})
