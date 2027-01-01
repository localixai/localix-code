/**
 * A window that is left loses nothing: its talk goes on with the person from app to app, until they begin a
 * new one, and an agent at work goes on in the stack.
 */
import { expect, test } from 'bun:test'

import { NOW, opened, says } from './support/spot.ts'
import { begun, turn } from './support/spot-begun.ts'

test('one talk goes on from app to app', async () => {
  const { tell, now, asks } = begun()
  await asks(1, 's1', true)
  tell(opened(2))
  expect(now()).toBe('s1')
})

test('a new chat opened in another project of Localix Code is a new one here, of that project', async () => {
  const { tell, talk, now, asks, answer } = begun()
  await asks(1, 's1', true)
  tell({ ...opened(2), now: { ...NOW, project: '/w/blog', folder: '/w/blog' } })
  answer()
  expect([now(), talk.state().now?.folder]).toEqual(['s3', '/w/blog'])
})

test('words that were not sent wait, wherever it is opened next', () => {
  const { tell, talk, now, answer, writes, written } = begun()
  tell(opened())
  answer()
  writes('s1', 'say that')
  talk.leave()
  tell(opened(2))
  expect([now(), written('s1')]).toEqual(['s1', 'say that'])
  // Of another project by then, they stand in the new one made for that.
  tell({ ...opened(3), now: { ...NOW, folder: '/w/blog' } })
  answer()
  expect([now(), written('s2')]).toEqual(['s2', 'say that'])
})

test('left at work it goes on, and its answer is unread until they come to it', async () => {
  const { tell, talk, asks, tells, lists, called, now } = begun()
  await asks(1, 's1', false)
  expect(talk.state().stage).toBe('gone')
  // Its place is drawn anew at once, so nothing blinks.
  expect(called).toEqual(['folds'])
  lists([{ id: 's1', turn: 'running' }])
  tells('s1', turn('idle'))
  lists([{ id: 's1', turn: 'idle' }])
  expect([...talk.state().unread].map(String)).toEqual(['s1'])
  tell(opened(2))
  expect(now()).toBe('s1')
  talk.leave()
  // Read, it goes on where the window is opened next.
  expect([called.at(-1), talk.state().unread.size]).toEqual(['folds', 0])
  tell(opened(3))
  expect(now()).toBe('s1')
})

test('a click in the app where the agent is at work folds the window, and does not stop it', async () => {
  const { tell, talk, asks, of } = begun()
  await asks(1, 's1', false)
  tell(opened(2))
  tell({ kind: 'touched', opening: 2 })
  expect(talk.state().stage).toBe('gone')
  expect(of('cancel')).toEqual([])
})

test('a click in the app folds the window, but for one in which something is half written', () => {
  const { tell, talk, writes, answer } = begun()
  const clicks = (opening: number) => {
    tell({ kind: 'touched', opening })
    return talk.state().stage
  }
  tell(opened(1))
  answer()
  // One told of an opening before is no more than late.
  expect(clicks(0)).toBe('open')
  // They look something up for what they write.
  writes('s1', 'is it true that')
  expect(clicks(1)).toBe('open')
  writes('s1', '')
  expect(clicks(1)).toBe('gone')
})

test('put away, the folded window is back the next time it is opened', () => {
  const { tell, talk, called } = begun()
  talk.hide()
  expect([talk.state().away, called.at(-1)]).toEqual([true, 'goes'])
  tell(opened())
  talk.leave()
  expect([talk.state().away, called.at(-1)]).toEqual([false, 'folds'])
})

test('one just asked is at work before its agent has said so', async () => {
  const { tell, talk, answer } = begun()
  tell(opened())
  answer()
  await says(talk)
  expect(talk.state().starting).toBe(true)
})

test('only New Session begins anew, and those before are gone back to', async () => {
  const { tell, talk, now, asks, answer, of } = begun()
  await asks(1, 's1', true)
  tell(opened(2))
  talk.anew()
  if (talk.state().session === null) answer()
  expect(now()).toBe('s2')
  // Nothing was asked in it yet, and it is the one that goes on all the same.
  talk.leave()
  tell(opened(3))
  expect(now()).toBe('s2')
  await says(talk)
  expect(of('session.delete')).toEqual([])
  talk.pick('s1')
  expect([now(), talk.state().opening]).toEqual(['s1', 3])
  talk.leave()
  tell(opened(4))
  expect(now()).toBe('s1')
})
