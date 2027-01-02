/**
 * What a chat asks comes to the window over other apps from any chat of this computer: it is brought
 * here with its question, and what is to be written may go to that very chat, opened over the app in front. What is said here is no system notice as well.
 */
import { expect, test } from 'bun:test'

import type { SessionView } from '@localix-code/contracts'

import { chatsShown, othersAsking } from '../src/small-window/spot/spot-asked.ts'
import { NOW, opened } from './support/spot.ts'
import { begun, turn } from './support/spot-begun.ts'

const waits = { id: 'far', turn: 'waiting', cwd: '/w/atlas' } as const
const asksOf = (id: string) => ({ asks: [{ id }] }) as unknown as Partial<SessionView>

test('a chat that waits asks here too, but for the one that stands here', async () => {
  const { store, talk, lists, asks, tell } = begun()
  const asking = () => othersAsking(store.snapshot().view, talk.state()).map(({ id }) => String(id))
  await asks(1, 's1', false)
  lists([waits, { id: 'quiet' }, { id: 'busy', turn: 'running' }, { id: 's1', turn: 'waiting' }])
  expect(asking()).toEqual(['far', 's1'])
  tell(opened(2))
  talk.pick('far')
  expect(asking()).toEqual(['s1'])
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

test('one that is pressed at the shelf is in Localix Code from then on, and here too', () => {
  const { tell, talk, lists, opens, tells, called } = begun()
  lists([waits])
  opens('far')
  tells('far', { ...turn('running'), ...asksOf('4') })
  tell({ kind: 'now', now: NOW })
  talk.goesTo('far')
  expect(called.at(-1)).toBe('home far /w/atlas front')
  tell(opened(3))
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
