/**
 * The hands of the panel's chats: one browser for all of them, and each chat's own files. A page is
 * given a file of the folder of the chat whose agent names it, and of no other chat's.
 */
import { expect, test } from 'bun:test'

import type { WindowHost } from '@localix-code/runtime'
import { standIn } from '@localix-code/runtime'

import type { FileReader } from '../src/hands/index.ts'
import { chatHands } from '../src/panel/chat-hands.ts'
import { failure } from './support/fake-debug.ts'

/** The panel's hands, whose one act gives the page the file it is named. */
function panel(folders: Readonly<Record<string, string>>) {
  const asked: unknown[] = []
  const made: FileReader[] = []
  const host = (files: FileReader): WindowHost => {
    made.push(files)
    return {
      kinds: ['browser'],
      description: 'the browser',
      state: () => [],
      tabs: () => [],
      acts: {},
    }
  }
  const request = standIn(async (_method, params) => {
    asked.push(params)
    return { size: 4, data: 'AAAA' }
  })
  const toolsOf = chatHands({
    host,
    request,
    chats: '/c',
    folderOf: (chat) => folders[chat] ?? null,
  })
  return { asked, made, toolsOf }
}

test('two chats of one panel are read files from their own folders alone', async () => {
  const { asked, made, toolsOf } = panel({ a: '/c/one', b: '/c/two' })
  toolsOf('a')
  toolsOf('b')
  const [one, two] = made
  expect(await one?.(['/c/one/a.pdf'])).toHaveLength(1)
  expect(await failure(one?.(['/c/two/b.pdf']) ?? Promise.resolve())).toContain('outside this chat')
  expect(await two?.(['/c/two/b.pdf'])).toHaveLength(1)
  expect(asked).toEqual([
    { root: '/c/one', path: 'a.pdf', bytes: true },
    { root: '/c/two', path: 'b.pdf', bytes: true },
  ])
})

test('a chat keeps its hands, and one whose folder is not known is given no file', async () => {
  const { asked, made, toolsOf } = panel({})
  expect(toolsOf('a')).toBe(toolsOf('a'))
  expect(made).toHaveLength(1)
  expect(await failure(made[0]?.(['/c/one/a.pdf']) ?? Promise.resolve())).toContain(
    'folder is not known',
  )
  expect(asked).toEqual([])
})

test('a chat that runs in the folder of all chats is given no file', async () => {
  const { asked, made, toolsOf } = panel({ a: '/c', b: '/' })
  toolsOf('a')
  toolsOf('b')
  for (const files of made)
    expect(await failure(files(['/c/two/b.pdf']))).toContain('no folder of its own')
  expect(asked).toEqual([])
})
