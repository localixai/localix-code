/**
 * What comes while the person is in another app looks out at the edge of the screen and opens no window: an answer stays there unread until they
 * go to it or come back to Localix Code. The window itself comes along by itself only with a call, and then takes no keys.
 */
import { expect, test } from 'bun:test'

import { NOW, opened, says } from './support/spot.ts'
import { begun } from './support/spot-begun.ts'

const ids = (of: Iterable<string>) => Array.from(of, String)
const at = (turn: 'idle' | 'running' | 'waiting', id = 'far') => [{ id, turn }]

test('an answer that comes while it is folded opens nothing, and is unread until they go to it', () => {
  const { tell, talk, lists, called } = begun()
  lists(at('running'))
  lists(at('idle'))
  const { unread, came } = talk.state()
  expect([ids(unread), String(came?.id), called]).toEqual([['far'], 'far', []])
  tell({ kind: 'now', now: NOW })
  talk.pick('far')
  tell(opened(1))
  expect([String(talk.state().current), talk.state().unread.size]).toEqual(['far', 0])
})

test('a question looks out as well, and answered it is no more than at work', () => {
  const { talk, lists } = begun()
  lists(at('running'))
  lists(at('waiting'))
  const asked = talk.state().came
  expect([String(asked?.id), talk.state().unread.size]).toEqual(['far', 0])
  lists(at('running'))
  expect(talk.state().came).toBe(asked)
  // The next one is told anew, though it is of the same session.
  lists(at('waiting'))
  expect(talk.state().came).not.toBe(asked)
})

test('of what was over before the page was there nothing is told', () => {
  const { talk, lists } = begun()
  lists([...at('idle'), ...at('waiting', 'near')])
  expect([talk.state().unread.size, talk.state().came]).toEqual([0, null])
})

test('what they have open before them is read as it comes', () => {
  const { tell, talk, lists, opens } = begun()
  opens('far')
  lists(at('running'))
  talk.pick('far')
  tell(opened(1))
  lists(at('idle'))
  expect(talk.state().unread.size).toBe(0)
})

test('folded with what had come before, it does not look out with that again', () => {
  const { tell, talk, lists } = begun()
  lists(at('running'))
  lists(at('idle'))
  tell(opened(1))
  talk.leave()
  expect([ids(talk.state().unread), talk.state().came]).toEqual([['far'], null])
})

test('back in Localix Code all of it is read', () => {
  const { tell, talk, lists } = begun()
  lists(at('running'))
  lists(at('idle'))
  tell({ kind: 'home' })
  expect(talk.state().unread.size).toBe(0)
})

test('opened with nobody asking it is theirs as soon as they do something in it', () => {
  const { tell, talk } = begun()
  tell(opened(1, 'along'))
  expect(talk.state().by).toBe('itself')
  talk.stay()
  expect(talk.state().by).toBe('person')
})

test('where the pointer rests they have a look at that chat, and are at their own still', () => {
  const { tell, talk, lists, opens, called } = begun()
  opens('own')
  opens('far')
  lists([{ id: 'own' }, ...at('idle')])
  tell({ kind: 'now', now: { ...NOW, session: 'own' } })
  talk.peeks('far')
  expect(called).toEqual(['open to look'])
  tell(opened(1, 'pointed'))
  const { session, current, by } = talk.state()
  expect([String(session), String(current), by]).toEqual(['far', 'own', 'pointer'])
  talk.unpeeks()
  expect([talk.state().stage, called.at(-1)]).toEqual(['gone', 'folds'])
  // Localix Code is come back to with the chat it has.
  tell({ kind: 'home' })
  expect(called.some((each) => each.startsWith('home'))).toBe(false)
})

test('what has looked out once does not come again as another session goes on', () => {
  const { tell, talk, lists, opens } = begun()
  opens('own')
  opens('far')
  const rows = (own: 'idle' | 'running', far: 'idle' | 'running') =>
    lists([
      { id: 'own', turn: own },
      { id: 'far', turn: far },
    ])
  rows('idle', 'running')
  rows('idle', 'idle')
  expect(talk.state().came?.id).toBe('far')
  talk.peeks('own')
  tell(opened(1, 'pointed'))
  expect(talk.state().came).toBe(null)
  talk.unpeeks()
  rows('running', 'idle')
  expect([talk.state().came, ids(talk.state().unread)]).toEqual([null, ['far']])
})

test('a chat the pointer has left before it came is not opened at all', () => {
  const { tell, talk, lists, opens, called } = begun()
  opens('far')
  lists(at('idle'))
  talk.peeks('far')
  talk.unpeeks()
  tell(opened(1, 'pointed'))
  expect([talk.state().stage, called.at(-1)]).toEqual(['gone', 'folds'])
})

test('pressed it has the keys, and goes back all the same as the pointer leaves', () => {
  const { tell, talk, lists, opens } = begun()
  opens('far')
  lists(at('idle'))
  tell({ kind: 'now', now: NOW })
  talk.peeks('far')
  tell(opened(1, 'pointed'))
  talk.presses()
  expect([String(talk.state().current), talk.state().by]).toEqual(['far', 'person'])
  talk.unpeeks()
  expect(talk.state().stage).toBe('gone')
})

test('what they write holds it, and sent, the pointer may take it back', () => {
  const { tell, talk, lists, opens } = begun()
  opens('far')
  lists(at('idle'))
  talk.peeks('far')
  tell(opened(1, 'pointed'))
  talk.stay()
  talk.unpeeks()
  expect(talk.state().stage).toBe('open')
  talk.post({
    type: 'prompt',
    session: 'far' as never,
    key: 'k' as never,
    parts: [{ kind: 'text', text: 'Go on' }],
  })
  talk.unpeeks()
  expect(talk.state().stage).toBe('gone')
})

test('on the way to a new one a new chat is looked at, and the one they are at is theirs still', () => {
  const { tell, talk, lists, opens } = begun()
  opens('far')
  lists(at('idle'))
  tell({ kind: 'now', now: { ...NOW, session: 'far' } })
  talk.peeksNew()
  tell(opened(1, 'pointed'))
  const { session, current, by } = talk.state()
  expect([session === null || String(session) !== 'far', String(current), by]).toEqual([
    true,
    'far',
    'pointer',
  ])
  talk.unpeeks()
  expect(talk.state().stage).toBe('gone')
})

test('pressed, the new one is theirs there, with the keys, though the window comes only after', () => {
  const { tell, talk, lists, opens, called } = begun()
  opens('far')
  lists(at('idle'))
  tell({ kind: 'now', now: { ...NOW, session: 'far' } })
  talk.goesNew()
  tell(opened(1, 'pointed'))
  talk.unpeeks()
  const { session, by, stage } = talk.state()
  expect([String(session) === 'far', by, stage]).toEqual([false, 'person', 'open'])
  expect(called.some((each) => each.startsWith('home'))).toBe(false)
})

test('with a new one begun the chat they were at last stays on the shelf, until something is asked in that', async () => {
  const { tell, talk, lists, opens } = begun()
  opens('far')
  lists(at('idle'))
  tell({ kind: 'now', now: { ...NOW, session: 'far' } })
  talk.goesNew()
  tell(opened(1, 'pointed'))
  opens('fresh')
  expect([String(talk.state().session), String(talk.state().current)]).toEqual(['fresh', 'far'])
  tell({ kind: 'now', now: NOW })
  expect(String(talk.state().current)).toBe('far')
  await says(talk, 'Go on')
  expect(String(talk.state().current)).toBe('fresh')
})

test('called by its keys it stays wherever the pointer goes, a message sent or not', async () => {
  const { tell, talk, opens } = begun()
  tell(opened(1))
  opens('fresh')
  await says(talk, 'Go on')
  talk.unpeeks()
  expect(talk.state().stage).toBe('open')
})

test('written in, the chat they only looked at is theirs, and the pointer may go', () => {
  const { tell, talk, lists, opens } = begun()
  opens('far')
  lists(at('idle'))
  tell({ kind: 'now', now: NOW })
  talk.peeks('far')
  tell(opened(1, 'pointed'))
  talk.stay()
  talk.unpeeks()
  const { stage, current, by } = talk.state()
  expect([stage, String(current), by]).toEqual(['open', 'far', 'person'])
  // And nothing that is pointed at takes its place.
  talk.peeks('other')
  expect(String(talk.state().session)).toBe('far')
})

test('called while a question looks out, the window is for that question', () => {
  const { tell, talk, lists, opens } = begun()
  opens('own')
  opens('far')
  tell({ kind: 'now', now: { ...NOW, session: 'own' } })
  lists([{ id: 'own' }, ...at('running')])
  lists([{ id: 'own' }, ...at('waiting')])
  tell(opened(1))
  expect(String(talk.state().session)).toBe('far')
})
