/**
 * What the rig's tests of a chat's queue do with it, as a page does: a prompt written in the chat,
 * the queue as the page shows it, and a chat with a turn of the agent's under way. The words are
 * the fake agent's (`localixd/crates/testkit/src/agent/script.rs`): `permit` waits for an answer,
 * so the turn is as long as the test needs it; `slow` ends by a stop alone when it is told to say
 * more than any test waits for.
 */
import type { Browser, Page, WebSocketRoute } from '@playwright/test'

import { answer, project, question, startChat } from './handover.ts'
import type { RelayRig } from './relay-rig.ts'
import type { Seen } from './web-tasks.ts'
import { act, newDevice, seen, until, webOpen } from './web-tasks.ts'

/** A turn only a stop ends: ten minutes of words. */
export const ENDLESS = 'slow 30000 20'

let written = 0

/** A message written in the chat and sent, as the page sends it: its key. */
export async function write(page: Page, chat: string, words: string): Promise<string> {
  const key = `q-${(written += 1)}-${Date.now()}`
  const parts = [{ kind: 'text', text: words }]
  await act(page, { type: 'prompt', session: chat, key, parts })
  return key
}

/** What waits in the chat's queue as the page shows it, in order. */
export const waits = (now: Seen, chat: string): string[] =>
  (now.sessions[chat]?.queue ?? []).map((prompt) => prompt.words)

const same = (one: readonly string[], other: readonly string[]) =>
  one.length === other.length && one.every((each, at) => each === other[at])

/** Waits until `words` wait in the chat's queue, all of them in localixd, standing for `held`. */
export const queued = (
  page: Page,
  chat: string,
  words: readonly string[],
  held: string | null = null,
) =>
  until(page, (now) => {
    const session = now.sessions[chat]
    return (
      session !== undefined &&
      same(waits(now, chat), words) &&
      session.queue.every((prompt) => prompt.state !== 'putting') &&
      session.held === held
    )
  })

/** Waits until the chat is at rest with exactly `words` said in it, none left in its queue. */
export const allSaid = (page: Page, chat: string, words: readonly string[]) =>
  until(page, (now) => {
    const session = now.sessions[chat]
    return (
      session?.turn.state === 'idle' &&
      session.queue.length === 0 &&
      session.held === null &&
      same(session.said, words)
    )
  })

/** The key of the prompt in the queue whose words are `words`. */
export async function keyOf(page: Page, chat: string, words: string): Promise<string> {
  const queue = (await seen(page)).sessions[chat]?.queue ?? []
  return queue.find((prompt) => prompt.words === words)?.key ?? ''
}

/** The question a `permit` turn waits on, answered: the turn ends. */
export const answered = async (page: Page, chat: string) =>
  answer(page, chat, await question(page, chat), 'allow')

/** A chat opened on another device of the person's. */
export async function openChat(page: Page, rig: RelayRig, chat: string): Promise<void> {
  await webOpen(page, rig)
  // A person opens a chat from the list, which comes after the connection is ready.
  await until(page, (now) => now.chats.includes(chat))
  await act(page, { type: 'session.open', id: chat })
  await until(page, (now) => now.sessions[chat]?.open === 'live')
}

/** Two devices of one person, and a chat of the first's whose turn is `first`, under way. */
export async function begun(browser: Browser, rig: RelayRig, first: string) {
  const a = await newDevice(browser, rig)
  const b = await newDevice(browser, rig)
  const wire = await wireOf(a.page)
  const root = await project(rig)
  await webOpen(a.page, rig)
  const chat = await startChat(a.page, root, first)
  await until(a.page, (now) => {
    const session = now.sessions[chat]
    return session?.open === 'live' && (session.turn.state === 'running' || session.asks.length > 0)
  })
  return { a, b, chat, wire }
}

/** What a connection loses: nothing, what the page says, or what it is told. */
type Loses = 'nothing' | 'said' | 'told'

/**
 * The page's connections to the machine, each of which passes here: made to lose what is said or
 * told with no word of it, as a network that is going does, and then cut, after which the page
 * makes another that loses nothing.
 */
async function wireOf(page: Page) {
  const open = new Set<{ readonly page: WebSocketRoute; readonly relay: WebSocketRoute }>()
  let loses: Loses = 'nothing'
  let heard: (() => void) | null = null
  await page.routeWebSocket(/\/v1\/connect\//, (socket) => {
    const relay = socket.connectToServer()
    open.add({ page: socket, relay })
    socket.onMessage((message) => {
      if (loses !== 'said') relay.send(message)
      heard?.()
    })
    relay.onMessage((message) => {
      if (loses !== 'told') socket.send(message)
    })
  })
  return {
    lose: (what: Loses) => void (loses = what),
    /** Resolves once the page put something on the wire after this was called. */
    saidSomething: () => new Promise<void>((done) => void (heard = done)),
    cut: async () => {
      const cut = Array.from(open)
      open.clear()
      const phases = (await seen(page)).phases.length
      for (const each of cut) {
        await each.relay.close({ code: 1012, reason: 'cut' })
        await each.page.close({ code: 1012, reason: 'cut' })
      }
      await until(page, (now) => now.phases.length > phases && now.phases.at(-1) !== 'ready')
      loses = 'nothing'
    },
  }
}
