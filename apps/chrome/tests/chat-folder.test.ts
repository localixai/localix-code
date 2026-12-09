/**
 * Each new chat of the panel in a folder of its own under the chats' folder localixd named: its
 * name from the moment and a random tail, made with `files/mkdir` before the chat starts there.
 * A chat started from another's model keeps that chat's folder; a folder that cannot be made
 * leaves the chat in the chats' folder itself, still inside what the browser may reach.
 */
import { describe, expect, test } from 'bun:test'
import { standIn } from '@localix-code/runtime'

import type { Intent } from '@localix-code/contracts'

import { chatFolderName, withOwnFolders } from '../src/panel/chat-folder.ts'

const CHATS = '/Users/me/.localix/chrome'

const newChat = (over: Partial<Extract<Intent, { type: 'session.new' }>> = {}): Intent => ({
  type: 'session.new',
  harness: null,
  cwd: null,
  prompt: null,
  model: null,
  ...over,
})

describe('a folder for each chat', () => {
  test('its name is the local moment, then a short random tail', () => {
    const at = new Date(2026, 11, 7, 9, 5, 3)
    expect(chatFolderName(at, () => 'a1b2')).toBe('2026-12-07-090503-a1b2')
  })

  test('a new chat is made its folder, then started in it', async () => {
    const made: unknown[] = []
    const acted: Intent[] = []
    const act = withOwnFolders({
      chats: CHATS,
      act: (intent) => acted.push(intent),
      request: standIn(async (method, params) => {
        made.push({ method, params })
        return {}
      }),
      name: () => 'one',
      log: () => undefined,
    })
    act(newChat())
    await Bun.sleep(0)
    expect(made).toEqual([
      { method: '_ai.localix/files/mkdir', params: { root: CHATS, path: 'one' } },
    ])
    expect(acted).toEqual([newChat({ cwd: `${CHATS}/one` })])
  })

  test('a new chat the home screen starts in the chats folder itself gets one of its own too', async () => {
    const acted: Intent[] = []
    const act = withOwnFolders({
      chats: CHATS,
      act: (intent) => acted.push(intent),
      request: standIn(async () => ({})),
      name: () => 'two',
      log: () => undefined,
    })
    act(newChat({ cwd: CHATS }))
    await Bun.sleep(0)
    expect(acted).toEqual([newChat({ cwd: `${CHATS}/two` })])
  })

  test('what is no new chat, or names its folder or another chat model, goes on as it was', () => {
    const acted: Intent[] = []
    const act = withOwnFolders({
      chats: CHATS,
      act: (intent) => acted.push(intent),
      request: () => Promise.reject(new Error('not asked')),
      name: () => 'one',
      log: () => undefined,
    })
    const model = { from: 's1', option: 'model', value: 'fast' } as never
    const kept = [{ type: 'ready' } as Intent, newChat({ cwd: `${CHATS}/old` }), newChat({ model })]
    for (const intent of kept) act(intent)
    expect(acted).toEqual(kept)
  })

  test('a folder that cannot be made leaves the chat in the chats folder, said in the log', async () => {
    const acted: Intent[] = []
    const said: string[] = []
    const act = withOwnFolders({
      chats: CHATS,
      act: (intent) => acted.push(intent),
      request: () => Promise.reject(new Error('refused')),
      name: () => 'one',
      log: (text) => said.push(text),
    })
    act(newChat())
    await Bun.sleep(0)
    expect(acted).toEqual([newChat({ cwd: CHATS })])
    expect(said.join(' ')).toContain('refused')
  })
})
