/**
 * A window that is left loses nothing: its talk goes on with the person from app to app, until they begin a
 * new one, and an agent at work goes on in the stack.
 */
import { expect, test } from 'bun:test'

import { atRest } from '../src/spot/spot-state.ts'
import { MAIL, NOW, opened, says, turns } from './support/spot.ts'
import { begun, named, turn } from './support/spot-begun.ts'

test('one talk goes on from app to app, and is of the one it was asked in last', async () => {
  const { tell, talk, now, asks } = begun()
  await asks(MAIL, 1, 's1', true)
  tell(opened(named('Slack'), 2))
  expect([now(), talk.apps.of('s1')?.name]).toEqual(['s1', 'Mail'])
  await says(talk)
  expect(talk.apps.of('s1')?.name).toBe('Slack')
})

test('a new chat opened in another project of Localix Code is a new one here, of that project', async () => {
  const { tell, talk, now, asks, answer } = begun()
  await asks(MAIL, 1, 's1', true)
  tell({ ...opened(named('Slack'), 2), now: { ...NOW, project: '/w/blog', folder: '/w/blog' } })
  answer()
  expect([now(), talk.state().now?.folder]).toEqual(['s3', '/w/blog'])
})

test('words that were not sent wait, wherever it is opened next', () => {
  const { tell, talk, now, answer, writes, written } = begun()
  tell(opened())
  answer()
  writes('s1', 'say that')
  talk.leave()
  tell(opened(named('Slack'), 2))
  expect([now(), written('s1')]).toEqual(['s1', 'say that'])
  // Of another project by then, they stand in the new one made for that.
  tell({ ...opened(MAIL, 3), now: { ...NOW, folder: '/w/blog' } })
  answer()
  expect([now(), written('s2')]).toEqual(['s2', 'say that'])
})

test('left at work it goes on in the stack, and says it is done until they come to it', async () => {
  const { tell, talk, asks, tells, called, now } = begun()
  await asks(MAIL, 1, 's1', false)
  const [work] = talk.state().works
  expect(talk.state().stage).toBe('gone')
  expect(work).toMatchObject({ session: 's1', app: { name: 'Mail' }, ended: false })
  // Its place is drawn anew at once, so nothing blinks.
  expect(called).toEqual(['folds'])
  tells('s1', turn('idle'))
  expect(atRest(talk.state().works)).toMatchObject([{ ended: true, seen: false }])
  tell(opened(MAIL, 2, 's1'))
  expect(now()).toBe('s1')
  talk.leave()
  // Read, it is behind the folded window's button, and goes on where that is opened next.
  expect(called.at(-1)).toBe('folds')
  expect(atRest(talk.state().works)).toEqual([])
  tell(opened(named('Slack'), 3))
  expect([talk.state().works, now()]).toEqual([[], 's1'])
})

test('put away from the stack, a talk is still the one the window goes on with', async () => {
  const { tell, talk, now, asks, tells } = begun()
  await asks(MAIL, 1, 's1', false)
  tells('s1', turn('idle'))
  const [work] = talk.state().works
  if (work === undefined) throw new Error('the stack is empty')
  talk.dismiss(work)
  expect([talk.state().works, talk.apps.of('s1')]).toEqual([[], null])
  tell(opened(MAIL, 2))
  expect(now()).toBe('s1')
})

test('a click in the app where the agent is at work folds the window, and does not stop it', async () => {
  const { tell, talk, asks, of } = begun()
  await asks(MAIL, 1, 's1', false)
  tell(opened(MAIL, 2))
  tell({ kind: 'touched', opening: 2 })
  expect(talk.state().stage).toBe('gone')
  expect(talk.state().works).toMatchObject([{ session: 's1', ended: false }])
  expect(of('cancel')).toEqual([])
})

test('a click in the app folds the window, but for one in which something is half written', () => {
  const { tell, talk, writes, answer } = begun()
  const clicks = (opening: number) => {
    tell({ kind: 'touched', opening })
    return talk.state().stage
  }
  tell(opened(MAIL, 1))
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
  expect([talk.state().away, called.at(-1)]).toEqual([true, 'leave'])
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
  talk.leave()
  expect(talk.state().works).toMatchObject([{ ended: false }])
})

test('a press on it in the corner brings its app in front, and it opens there', async () => {
  const { tell, talk, now, asks, called } = begun()
  await asks(MAIL, 1, 's1', false)
  const [work] = talk.state().works
  if (work === undefined) throw new Error('nothing is at work')
  // Another chat is begun meanwhile, and would go on.
  tell(opened(named('Slack'), 2))
  talk.anew()
  await turns()
  talk.leave()
  talk.bring(work)
  expect(called.at(-1)).toBe('bring Mail s1')
  tell(opened(MAIL, 3, 's1'))
  expect([now(), talk.state().works]).toEqual(['s1', []])
  talk.leave()
  expect(talk.state().works).toMatchObject([{ session: 's1', app: { name: 'Mail' } }])
})

test('two agents work at once, each by the app it was asked in', async () => {
  const { tell, tells, talk, asks, answer } = begun()
  await asks(MAIL, 1, 's1', false)
  tell(opened(named('Slack'), 2))
  talk.anew()
  answer()
  await says(talk)
  tells('s2', turn('running'))
  talk.leave()
  expect(talk.state().works.map(({ session, app }) => [String(session), app.name])).toEqual([
    ['s1', 'Mail'],
    ['s2', 'Slack'],
  ])
})

test('only New Session begins anew, and those before are gone back to', async () => {
  const { tell, talk, now, asks, answer, of } = begun()
  await asks(MAIL, 1, 's1', true)
  tell(opened(MAIL, 2))
  talk.anew()
  if (talk.state().session === null) answer()
  expect(now()).toBe('s2')
  // Nothing was asked in it yet, and it is the one that goes on all the same.
  talk.leave()
  tell(opened(named('Slack'), 3))
  expect(now()).toBe('s2')
  await says(talk)
  expect(of('session.delete')).toEqual([])
  talk.pick('s1')
  expect([now(), talk.state().opening]).toEqual(['s1', 3])
  talk.leave()
  tell(opened(MAIL, 4))
  expect(now()).toBe('s1')
})
