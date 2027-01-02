/**
 * Which sessions stand at the edge of the screen (`small-window/spot/spot-shelf.tsx`): those that go on, ask, or have an answer nobody has read, the last
 * written in first, and the chat the person is at, whatever it does.
 */
import { expect, test } from 'bun:test'

import { onEdge } from '../src/small-window/spot/spot-shelf.tsx'
import { begun } from './support/spot-begun.ts'

test('what goes on, asks or is unread stands there, and the chat they are at', () => {
  const { store, talk, lists } = begun()
  const all = (said: 'idle' | 'running') =>
    lists([
      { id: 'idle' },
      { id: 'works', turn: 'running' },
      { id: 'said', turn: said },
      { id: 'asks', turn: 'waiting' },
      { id: 'here' },
    ])
  const edge = () =>
    onEdge(store.snapshot().view, { ...talk.state(), current: 'here' }).map(({ id, is }) => [
      String(id),
      is,
    ])
  all('running')
  all('idle')
  expect(edge()).toEqual([
    ['works', 'works'],
    ['said', 'said'],
    ['asks', 'asks'],
    ['here', 'rests'],
  ])
})
