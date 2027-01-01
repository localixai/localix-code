/**
 * What a chat asks comes to the window over other apps from any chat of this computer: it is brought
 * here with its question, stands over the open window until it is answered or folded away, and what
 * is to be written goes to that very chat, opened over the app in front. What is said here is no system notice as well.
 */
import { expect, test } from 'bun:test'

import type { SessionView } from '@localix-code/contracts'

import { askIn, chatsShown, othersAsking } from '../src/spot/spot-asked.ts'
import { MAIL, NOW, opened } from './support/spot.ts'
import { begun, turn } from './support/spot-begun.ts'

const waits = { id: 'far', turn: 'waiting', cwd: '/w/atlas' } as const
const asksOf = (id: string) => ({ asks: [{ id }] }) as unknown as Partial<SessionView>

test('a chat that waits asks here too, but for one that stands here or in the stack already', async () => {
  const { store, talk, lists, asks, tell } = begun()
  const asking = () => othersAsking(store.snapshot().view, talk.state()).map(({ id }) => String(id))
  await asks(MAIL, 1, 's1', false)
  lists([waits, { id: 'quiet' }, { id: 'busy', turn: 'running' }, { id: 's1', turn: 'waiting' }])
  expect(asking()).toEqual(['far'])
  tell(opened(MAIL, 2, null))
  talk.pick('far')
  expect(asking()).toEqual([])
})

test('put away, or with notices off, nothing comes unasked', () => {
  const { store, talk, lists } = begun()
  lists([waits])
  const { view } = store.snapshot()
  talk.hide()
  expect(othersAsking(view, talk.state())).toEqual([])
  const off = { ...view, settings: { ...view.settings, notifications: 'off' as const } }
  expect(othersAsking(off, { ...talk.state(), away: false })).toEqual([])
})

test('the next question is another one, though the last was folded away', () => {
  const { store, talk, lists, opens, tells } = begun()
  lists([waits])
  opens('far')
  tells('far', asksOf('4'))
  const now = () => askIn(store.snapshot().view, 'far')
  talk.coming.later.put(now())
  tells('far', asksOf('5'))
  expect(talk.coming.later.now()).not.toContain(now())
})

test('one that is to be written to opens over the app in front, with the keys and its question', () => {
  const { tell, talk, lists, opens, tells, called } = begun()
  lists([waits])
  opens('far')
  tells('far', { ...turn('running'), ...asksOf('4') })
  tell({ kind: 'now', now: NOW })
  talk.pick('far')
  expect(called.at(-1)).toBe('open null')
  tell(opened(MAIL, 3))
  expect([String(talk.state().session), talk.state().now?.folder]).toEqual(['far', '/w/atlas'])
})

test('an answer that waits at the edge is no notice of the system’s as well', () => {
  const { store, talk, lists } = begun()
  lists([{ id: 'far', turn: 'running' }])
  lists([{ id: 'far', turn: 'idle' }])
  const { view } = store.snapshot()
  expect(chatsShown(view, talk.state()).map(String)).toEqual(['far'])
  const off = { ...view, settings: { ...view.settings, notifications: 'off' as const } }
  expect(chatsShown(off, talk.state())).toEqual([])
})
