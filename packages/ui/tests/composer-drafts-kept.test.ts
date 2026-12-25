/**
 * The composers' unsent words by chat: the chat written last is the last of them, one emptied is
 * let go, only the newest are kept, and what is put into a chat no composer shows waits in its draft.
 */
import { expect, test } from 'bun:test'

import { EMPTY_DRAFT } from '../src/host.tsx'
import { createDrafts } from '../src/page/drafts.ts'

const said = (text: string) => ({ ...EMPTY_DRAFT, text })

test('the chat written last comes last, and one emptied is let go', () => {
  const drafts = createDrafts({ a: said('one'), b: said('two') }, () => undefined)
  drafts.write('c', said('three'))
  drafts.write('a', said('one more'))
  expect(Object.entries(drafts.all()).map(([key, { text }]) => [key, text])).toEqual([
    ['b', 'two'],
    ['c', 'three'],
    ['a', 'one more'],
  ])
  drafts.write('c', EMPTY_DRAFT)
  expect(Object.keys(drafts.all())).toEqual(['b', 'a'])
  expect(drafts.read('c')).toEqual(EMPTY_DRAFT)
  drafts.flush()
})

test('the oldest goes past twenty-five, and a chat emptied makes no room it does not need', () => {
  const keys = Array.from({ length: 25 }, (_, at) => `chat-${at}`)
  const drafts = createDrafts(
    Object.fromEntries(keys.map((key) => [key, said(key)])),
    () => undefined,
  )
  drafts.write('chat-0', said('again'))
  expect(Object.keys(drafts.all())).toEqual([...keys.slice(1), 'chat-0'])
  drafts.write('new', said('new'))
  expect(Object.keys(drafts.all())).toEqual([...keys.slice(2), 'chat-0', 'new'])
  drafts.write('elsewhere', EMPTY_DRAFT)
  expect(Object.keys(drafts.all())).toEqual([...keys.slice(2), 'chat-0', 'new'])
  drafts.flush()
})

test('what is put into a chat with no composer waits in its draft, and is saved at once', () => {
  let saves = 0
  const drafts = createDrafts({}, () => void (saves += 1))
  drafts.insert('a', { parts: [{ kind: 'text', text: 'look at this' }] }, () => undefined)
  expect(drafts.read('a')).not.toEqual(EMPTY_DRAFT)
  expect(saves).toBe(1)
})
