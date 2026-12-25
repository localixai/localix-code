/**
 * LXD-060 in each engine, through the web's host against a real localixd behind the relay: a chat's
 * queue is the machine's. What is written while a turn runs goes by itself with every window
 * closed; another device shows the queue as it opens the chat and as it changes; a stop, a failed
 * turn and a restart of localixd make it wait for Resume; "Send now" stops the turn alone; a prompt
 * taken back to edit goes to one field and never to the agent; and a connection lost while a
 * message is sent, on its way there or on the answer's way back, loses nothing and sends nothing
 * twice. Every wait is for what the page shows or the machine says, never for a time.
 */
import { expect, test } from '@playwright/test'

import {
  allSaid,
  answered,
  begun,
  ENDLESS,
  keyOf,
  openChat,
  queued,
  waits,
  write,
} from '../../support/queue.ts'
import type { RelayRig } from '../../support/relay-rig.ts'
import { startRig } from '../../support/relay-rig.ts'
import { TEST_PAGE } from '../../support/test-page.ts'
import { act, onMachine, seen, until } from '../../support/web-tasks.ts'

test.describe.configure({ timeout: 240_000 })

let rig: RelayRig
test.beforeEach(async () => {
  rig = await startRig(TEST_PAGE)
})
test.afterEach(async () => {
  await rig.stop()
})

test('two messages written during a turn go one after another with every window closed', async ({
  browser,
}) => {
  // The turn ends by itself, some seconds after both are written: nobody is there to end it.
  const first = 'slow 60 100'
  const { a, b, chat } = await begun(browser, rig, first)
  await write(a.page, chat, 'say two')
  const last = await write(a.page, chat, 'say three')
  await queued(a.page, chat, ['say two', 'say three'])
  await a.context.close()
  // No page is open on the machine: only its own command line asks what became of the last.
  const { call } = onMachine(rig)
  const state = async () =>
    (await call('_ai.localix/queue/get', { sessionId: chat, key: last }))['state']
  await expect.poll(state, { timeout: 60_000 }).toBe('sent')
  await openChat(b.page, rig, chat)
  await allSaid(b.page, chat, [first, 'say two', 'say three'])
})

test('another device shows the queue as it opens the chat, and both show each change', async ({
  browser,
}) => {
  const { a, b, chat } = await begun(browser, rig, 'permit')
  await write(a.page, chat, 'say two')
  await write(a.page, chat, 'say three')
  await queued(a.page, chat, ['say two', 'say three'])
  await openChat(b.page, rig, chat)
  // Read at once: the queue comes in the answer that opens the chat, not after it.
  expect(waits(await seen(b.page), chat)).toEqual(['say two', 'say three'])
  await write(b.page, chat, 'say four')
  await queued(a.page, chat, ['say two', 'say three', 'say four'])
  const two = await keyOf(a.page, chat, 'say two')
  await act(a.page, { type: 'queue.remove', session: chat, key: two })
  await queued(b.page, chat, ['say three', 'say four'])
  await act(b.page, { type: 'queue.merge', session: chat, key: 'merged-1' })
  await queued(a.page, chat, ['say three\n\nsay four'])
  await answered(b.page, chat)
  const said = ['permit', 'say three\n\nsay four']
  await allSaid(a.page, chat, said)
  await allSaid(b.page, chat, said)
})

test('a stop holds the queue on both devices, and Resume lets it go on in order', async ({
  browser,
}) => {
  const { a, b, chat } = await begun(browser, rig, ENDLESS)
  await openChat(b.page, rig, chat)
  await write(a.page, chat, 'say two')
  await write(a.page, chat, 'say three')
  await queued(b.page, chat, ['say two', 'say three'])
  await act(a.page, { type: 'cancel', session: chat })
  for (const { page } of [a, b]) {
    await queued(page, chat, ['say two', 'say three'], 'cancelled')
    await until(page, (now) => now.sessions[chat]?.turn.state === 'idle')
    expect((await seen(page)).sessions[chat]?.said).toEqual([ENDLESS])
  }
  await act(b.page, { type: 'queue.resume', session: chat })
  for (const { page } of [a, b]) await allSaid(page, chat, [ENDLESS, 'say two', 'say three'])
})

test('"Send now" stops the turn for its message, and the queue goes on after it', async ({
  browser,
}) => {
  const { a, chat } = await begun(browser, rig, ENDLESS)
  await write(a.page, chat, 'say two')
  await write(a.page, chat, 'say three')
  await queued(a.page, chat, ['say two', 'say three'])
  const key = await keyOf(a.page, chat, 'say three')
  await act(a.page, { type: 'queue.now', session: chat, key })
  // Nobody says Resume: the stop was for the message, not for the queue.
  await allSaid(a.page, chat, [ENDLESS, 'say three', 'say two'])
})

test('a message taken back to edit on two devices at once goes to one field, never to the agent', async ({
  browser,
}) => {
  const { a, b, chat } = await begun(browser, rig, 'permit')
  await write(a.page, chat, 'say two')
  await write(a.page, chat, 'say three')
  await openChat(b.page, rig, chat)
  await queued(b.page, chat, ['say two', 'say three'])
  const key = await keyOf(a.page, chat, 'say two')
  const edit = { type: 'queue.edit', session: chat, key }
  await Promise.all([act(a.page, edit), act(b.page, edit)])
  for (const { page } of [a, b]) await queued(page, chat, ['say three'])
  await answered(a.page, chat)
  for (const { page } of [a, b]) await allSaid(page, chat, ['permit', 'say three'])
  const back = [...(await seen(a.page)).back, ...(await seen(b.page)).back]
  expect(back).toEqual(['say two'])
})

test('a failed turn holds what waits behind it', async ({ browser }) => {
  const { a, chat } = await begun(browser, rig, 'permit')
  await write(a.page, chat, 'fail')
  await write(a.page, chat, 'say three')
  await queued(a.page, chat, ['fail', 'say three'])
  await answered(a.page, chat)
  await queued(a.page, chat, ['say three'], 'error')
  expect((await seen(a.page)).sessions[chat]?.said).toEqual(['permit', 'fail'])
  await act(a.page, { type: 'queue.resume', session: chat })
  await allSaid(a.page, chat, ['permit', 'fail', 'say three'])
})

test('a restart of localixd keeps the queue and holds it until Resume', async ({ browser }) => {
  const { a, b, chat } = await begun(browser, rig, ENDLESS)
  await openChat(b.page, rig, chat)
  await write(a.page, chat, 'say two')
  await write(a.page, chat, 'say three')
  await queued(a.page, chat, ['say two', 'say three'])
  await rig.ask({ restart: {} })
  for (const { page } of [a, b]) {
    await until(page, (now) => now.phases.at(-1) === 'ready')
    await queued(page, chat, ['say two', 'say three'], 'restarted')
    expect((await seen(page)).sessions[chat]?.said).not.toContain('say two')
  }
  await act(b.page, { type: 'queue.resume', session: chat })
  for (const { page } of [a, b]) {
    await until(page, (now) => {
      const session = now.sessions[chat]
      return session?.turn.state === 'idle' && session.said.at(-1) === 'say three'
    })
    const said = (await seen(page)).sessions[chat]?.said ?? []
    expect(said.filter((words) => words.startsWith('say'))).toEqual(['say two', 'say three'])
  }
})

for (const [lost, words] of [
  ['said', 'a message lost on its way to the machine'],
  ['told', 'a message whose answer was lost'],
] as const) {
  test(`${words} goes once the connection is back, and once only`, async ({ browser }) => {
    const { a, b, chat, wire } = await begun(browser, rig, 'permit')
    await openChat(b.page, rig, chat)
    wire.lose(lost)
    const went = wire.saidSomething()
    await write(a.page, chat, 'say two')
    await went
    // Told, the machine has it before the connection goes; said, it never came.
    if (lost === 'told') await queued(b.page, chat, ['say two'])
    await wire.cut()
    for (const { page } of [a, b]) await queued(page, chat, ['say two'])
    await answered(b.page, chat)
    for (const { page } of [a, b]) await allSaid(page, chat, ['permit', 'say two'])
  })
}

test('a message taken back as the connection goes comes back once and is not sent', async ({
  browser,
}) => {
  const { a, b, chat, wire } = await begun(browser, rig, 'permit')
  await openChat(b.page, rig, chat)
  await write(a.page, chat, 'say two')
  await queued(b.page, chat, ['say two'])
  await queued(a.page, chat, ['say two'])
  const key = await keyOf(a.page, chat, 'say two')
  wire.lose('told')
  await act(a.page, { type: 'queue.edit', session: chat, key })
  await queued(b.page, chat, [])
  await wire.cut()
  await until(a.page, (now) => now.back.length > 0)
  await queued(a.page, chat, [])
  await answered(b.page, chat)
  for (const { page } of [a, b]) await allSaid(page, chat, ['permit'])
  expect((await seen(a.page)).back).toEqual(['say two'])
})

test('a stop pressed as the connection goes stops the turn once it is back', async ({
  browser,
}) => {
  const { a, b, chat, wire } = await begun(browser, rig, ENDLESS)
  await openChat(b.page, rig, chat)
  await write(a.page, chat, 'say two')
  await queued(a.page, chat, ['say two'])
  wire.lose('said')
  const went = wire.saidSomething()
  await act(a.page, { type: 'cancel', session: chat })
  await went
  await wire.cut()
  for (const { page } of [a, b]) {
    await queued(page, chat, ['say two'], 'cancelled')
    await until(page, (now) => now.sessions[chat]?.turn.state === 'idle')
  }
})
