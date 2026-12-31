/**
 * Which message brings a chat to its end (`session/sent-here.ts`): one this page has just sent, shown as it goes. One that waited
 * in the queue, and one from another device, come while the person may read elsewhere in the chat, and move nobody.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { PromptKey, SessionView, UserItem } from '@localix-code/contracts'
import { itemId, promptKey } from '@localix-code/contracts'

import { newPromptKey } from '../src/lib/prompt-key.ts'
import { useSentHere } from '../src/session/sent-here.ts'
import { tool } from './support/items.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => page.happyDOM.close())

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
})

type Chat = Pick<SessionView, 'items' | 'queue'>

const asked = (key: PromptKey, subagent: string | null = null): UserItem => {
  const id = itemId(key)
  if (id === null) throw new Error('no id')
  return { kind: 'user', id, subagent, parts: [], at: 0, echo: 'sent' }
}
const waits = (key: PromptKey): Chat['queue'] => [
  { key, parts: [], state: 'waiting', editable: true },
]

let sent: string | undefined
function Probe({ chat }: { readonly chat: Chat }) {
  sent = useSentHere(chat)
  return null
}

async function told(chat: Chat): Promise<string | undefined> {
  root ??= createRoot(document.createElement('div'))
  await act(async () => root?.render(<Probe chat={chat} />))
  return sent
}

test('a message this page has sent is told as it is shown, and still while its answer comes', async () => {
  const key = newPromptKey()
  expect(await told({ items: [asked(key)], queue: [] })).toBe(key)
  expect(await told({ items: [asked(key), tool('t1', { title: 'Run' })], queue: [] })).toBe(key)
})

test('one from another device is not, nor one a subagent was given', async () => {
  const elsewhere = promptKey('00000000-0000-4000-8000-000000000000')
  if (elsewhere === null) throw new Error('no key')
  expect(await told({ items: [asked(elsewhere)], queue: [] })).toBeUndefined()
  expect(await told({ items: [asked(newPromptKey(), 't1')], queue: [] })).toBeUndefined()
})

test('one that waited in the queue is not, as its turn comes', async () => {
  const key = newPromptKey()
  expect(await told({ items: [], queue: waits(key) })).toBeUndefined()
  expect(await told({ items: [asked(key)], queue: [] })).toBeUndefined()
})
