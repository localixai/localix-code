/**
 * A window that is left loses nothing: its talk goes on with the person from app to app, and left for
 * long waits for the apps it was in, until the person begins a new one; an agent at work goes on in the
 * stack; and what is done with gives its hold back.
 */
import { afterEach, expect, setSystemTime, test } from 'bun:test'

import { askHands, handsAskNow } from '../src/spot/hands-ask.ts'
import type { Look } from '../src/spot/spot-port.ts'
import { STILL_MS } from '../src/spot/spot-kept.ts'
import { atRest } from '../src/spot/spot-state.ts'
import { LOOK, NOW, opened, presses, turns } from './support/spot.ts'
import { begun, inApp, titled, turn } from './support/spot-begun.ts'

afterEach(() => void setSystemTime())

test('one talk goes on from app to app, and is of both', async () => {
  const { tell, talk, now, asks, called } = begun()
  await asks(titled('Cats'), 1, 's1', true)
  tell(opened(inApp('Slack'), 2))
  expect(now()).toEqual(['s1', null])
  talk.press('fix')
  await turns()
  expect(talk.places.under('s1').map(({ app, desk }) => [app.name, desk])).toEqual([
    ['Mail', 1],
    ['Slack', 2],
  ])
  // The agent still reaches the app before.
  expect(called).not.toContain('release 1')
})

test('however long after and wherever, it goes on, and what can be done there is offered', async () => {
  const { tell, talk, now, asks, writes } = begun()
  await asks(titled('Cats'), 1, 's1', true)
  setSystemTime(Date.now() + 20 * STILL_MS)
  tell(opened(inApp('Slack'), 2))
  expect(now()).toEqual(['s1', null])
  writes('s1', 'half a')
  talk.leave()
  tell(opened(titled('Birds', 'w9'), 3))
  expect(now()).toEqual(['s1', null])
})

test('a new chat opened in another project of Localix Code is a new one here, of that project', async () => {
  const { tell, talk, now, asks, answer } = begun()
  await asks(LOOK, 1, 's1', true)
  const inBlog = { ...NOW, project: '/w/blog', folder: '/w/blog' }
  tell({ ...opened(inApp('Slack'), 2), now: inBlog })
  answer()
  expect([...now(), talk.state().now?.folder]).toEqual(['s3', null, '/w/blog'])
})

test('what is read goes along to another app, and a text to put in does not', async () => {
  const { tell, tells, talk, now, answer } = begun()
  tell(opened(titled('Cats'), 1))
  answer()
  const session = talk.state().session ?? ('' as never)
  talk.post({ type: 'prompt', session, key: 'k' as never, parts: [{ kind: 'text', text: 'hi' }] })
  await turns()
  tells('s1', turn('running'))
  tells('s1', turn('idle'))
  talk.leave()
  tell(opened(inApp('Slack', { ...LOOK, text: '' }), 2))
  expect(now()).toEqual(['s1', 'own'])
})

test('of another text the talk goes on, and the buttons are offered anew', async () => {
  const { tell, now, asks } = begun()
  await asks(LOOK, 1, 's1', true)
  tell(opened({ ...LOOK, text: 'the cat' }, 2))
  expect(now()).toEqual(['s1', null])
})

test('in a field they went to since, the buttons are for that field', async () => {
  const { tell, now, asks } = begun()
  const page: Look = { ...LOOK, text: '', spot: { ...LOOK.spot, path: [] } }
  await asks(page, 1, 's1', true)
  tell(opened(page, 2))
  expect(now()).toEqual(['s1', 'fix'])
  tell(opened(LOOK, 3))
  expect(now()).toEqual(['s1', null])
})

test('words that were not sent wait, wherever it is opened next', () => {
  const { tell, talk, now, answer, writes, written } = begun()
  tell(opened(titled('Cats'), 1))
  answer()
  writes('s1', 'say that')
  talk.leave()
  tell(opened(inApp('Slack'), 2))
  expect(now()).toEqual(['s1', null])
  // Of another project by then, they stand in the new one made for that.
  tell({ ...opened(LOOK, 3), now: { ...NOW, folder: '/w/blog' } })
  answer()
  expect([now()[0], written('s2')]).toEqual(['s2', 'say that'])
})

test('left at work it goes on in the stack, and says it is done until they come to it', async () => {
  const { tell, talk, asks, tells, called, now } = begun()
  await asks(LOOK, 1, 's1', false)
  const [work] = talk.state().works
  expect(talk.state().stage).toBe('gone')
  expect(work).toMatchObject({ session: 's1', desk: 1, app: { name: 'Mail' }, ended: false })
  expect(talk.places.under('s1').at(-1)?.desk).toBe(1)
  // Its place is drawn anew at once, so nothing blinks.
  expect(called).toEqual(['folds'])
  tells('s1', turn('idle'))
  expect(atRest(talk.state().works)).toMatchObject([{ ended: true, seen: false }])
  tell(opened(titled('Sent'), 2, 1))
  expect(now()).toEqual(['s1', 'fix'])
  talk.leave()
  // Read, it is behind the folded window's button, and goes on where that is opened next.
  expect(called.at(-1)).toBe('folds')
  expect(atRest(talk.state().works)).toEqual([])
  tell(opened(inApp('Slack'), 3))
  expect([talk.state().works, now()[0]]).toEqual([[], 's1'])
})

test('put away from the stack, a talk is still its app’s', async () => {
  const { tell, talk, now, asks, tells, called } = begun()
  await asks(LOOK, 1, 's1', false)
  tells('s1', turn('idle'))
  const [work] = talk.state().works
  if (work === undefined) throw new Error('the stack is empty')
  talk.dismiss(work)
  expect(called.at(-1)).toBe('release 1')
  tell(opened(LOOK, 2))
  expect(now()).toEqual(['s1', 'fix'])
})

test('what they choose in the app under the open window is what is asked about', async () => {
  let sees: Look | null = null
  const { tell, talk, called } = begun(() => sees)
  tell(opened(titled('Cats'), 1))
  const chosen = { ...LOOK.spot.chosen, text: 'Do you like it?' }
  sees = { ...LOOK, text: '', spot: { ...LOOK.spot, chosen } }
  tell({ kind: 'touched', desk: 1 })
  await turns()
  expect(called).toEqual(['again 1 any'])
  expect(talk.state().stage).toBe('open')
  expect(talk.state().look?.spot.chosen.text).toBe('Do you like it?')
})

test('a click in the app leaves an answer to be put in where it is', async () => {
  const { tell, talk, asks, called, now } = begun(() => ({
    ...LOOK,
    text: '',
  }))
  await asks(LOOK, 1, 's1', true)
  tell(opened(LOOK, 2))
  tell({ kind: 'touched', desk: 2 })
  await turns()
  expect(called.at(-1)).toBe('again 2')
  expect(now()).toEqual(['s1', 'fix'])
  expect(talk.state().look?.text).toBe(LOOK.text)
})

test('a click in the app where the agent is at work folds the window, and does not stop it', async () => {
  const { tell, talk, asks, of } = begun()
  await asks(LOOK, 1, 's1', false)
  tell(opened(LOOK, 2))
  tell({ kind: 'touched', desk: 2 })
  await turns()
  expect(talk.state().stage).toBe('gone')
  expect(talk.state().works).toMatchObject([{ session: 's1', ended: false }])
  expect(of('cancel')).toEqual([])
})

test('the person who goes on in the app folds the window, and one who chooses there does not', async () => {
  let sees = LOOK
  const { tell, tells, talk, writes, answer } = begun(() => sees)
  const page: Look = { ...LOOK, text: '', spot: { ...LOOK.spot, path: [] } }
  const touches = async (look: Look) => {
    sees = look
    tell({ kind: 'touched', desk: Number(talk.state().desk) })
    await turns()
    return talk.state().stage
  }
  tell(opened(page, 1))
  answer()
  // Another field is what they would ask about; typing in it is their own work.
  expect(await touches(LOOK)).toBe('open')
  expect(await touches({ ...LOOK, text: 'teh cat s' })).toBe('gone')
  // A question half written waits while they look something up.
  tell(opened(page, 2))
  writes('s1', 'is it true that')
  expect(await touches(page)).toBe('open')
  writes('s1', '')
  expect(await touches(page)).toBe('gone')
  // An answer that is only read is left by a click, and stays where words are chosen.
  tell(opened(inApp('Slack', page), 3))
  if (talk.state().session === null) answer()
  const session = talk.state().session ?? ('' as never)
  const parts = [{ kind: 'text', text: 'what is this?' }] as const
  talk.post({ type: 'prompt', session, key: 'k' as never, parts })
  await turns()
  tells(session, turn('running'))
  tells(session, turn('idle'))
  const chosen = { ...page.spot.chosen, text: 'Do you like it?' }
  expect(await touches({ ...page, spot: { ...page.spot, chosen } })).toBe('open')
  expect(await touches(page)).toBe('gone')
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
  const { tell, talk, answer, of } = begun()
  tell(opened())
  answer()
  const brief = await presses({ of }, talk, 'fix')
  expect(talk.state().starting).toBe(true)
  talk.leave()
  expect(talk.state().works).toHaveLength(1)
  // What the message is about is still told, though the window is shut.
  expect(await brief()).toContain('1| teh cat')
})

test('a question of its hands goes with the turn that asked it, seen or not', async () => {
  const { talk, asks, tells } = begun()
  await asks(LOOK, 1, 's1', false)
  tells('s1', turn('running'))
  const asked = askHands('s1', 'Press “Send” in Mail?', 'Press')
  tells('s1', turn('running'))
  expect(handsAskNow('s1')).not.toBeNull()
  tells('s1', turn('idle'))
  expect(await asked).toBe(false)
  expect([handsAskNow('s1'), talk.state().works[0]?.ended]).toEqual([null, true])
})

test('brought back from the corner, its agent goes on in the hold it began in', async () => {
  const { tell, tells, talk, now, asks, called, due } = begun()
  await asks(titled('Cats'), 1, 's1', false)
  const [work] = talk.state().works
  if (work === undefined) throw new Error('nothing is at work')
  talk.bring(work)
  expect(called.at(-1)).toBe('bring 1')
  // The agent has gone to another page of that window meanwhile.
  tell(opened(titled('Sent'), 2, 1))
  expect(now()).toEqual(['s1', 'fix'])
  expect(talk.state().works).toEqual([])
  expect(talk.isOpen('s1')).toBe(true)
  // However long its question waited, what it was about can still be done.
  tells('s1', turn('running'))
  for (const each of due) each()
  expect(talk.places.under('s1').at(-1)?.desk).toBe(1)
  expect(called).not.toContain('release 1')
  talk.leave()
  expect(talk.isOpen('s1')).toBe(false)
  expect(called.slice(-2)).toEqual(['release 2', 'folds'])
  expect(talk.state().works).toMatchObject([{ session: 's1', desk: 1 }])
  // Asked anew it is in the new hold, and the old one ends as the agent does.
  tell(opened(titled('Sent'), 3, 1))
  talk.press('fix')
  await turns()
  tells('s1', turn('running'))
  expect(talk.places.under('s1').at(-1)?.desk).toBe(3)
  expect(called).not.toContain('release 1')
  tells('s1', turn('idle'))
  expect(called.at(-1)).toBe('release 1')
})

test('the shortcut in a window that is worked in brings its talk, whatever the page', async () => {
  const { tell, now, asks } = begun()
  await asks(titled('Cats'), 1, 's1', false)
  tell(opened(titled('Sent'), 2))
  expect(now()).toEqual(['s1', 'fix'])
})

test('two agents work at once, each in its own window', async () => {
  const { tell, tells, talk, asks, answer } = begun()
  await asks(titled('Cats'), 1, 's1', false)
  tell(opened(inApp('Slack'), 2))
  talk.anew()
  answer()
  talk.press('fix')
  await turns()
  tells('s2', turn('running'))
  talk.leave()
  expect(talk.state().works.map(({ session }) => String(session))).toEqual(['s1', 's2'])
  expect([talk.places.under('s1').at(-1)?.desk, talk.places.under('s2').at(-1)?.desk]).toEqual([
    1, 2,
  ])
})

test('only New Session begins anew, and those before are gone back to', async () => {
  const { tell, talk, now, asks, answer, of } = begun()
  await asks(LOOK, 1, 's1', true)
  tell(opened(LOOK, 2))
  talk.anew()
  if (talk.state().session === null) answer()
  expect(now()).toEqual(['s2', null])
  // Nothing was asked in it yet, and it is the one that goes on all the same.
  talk.leave()
  tell(opened(inApp('Slack'), 3))
  expect(now()).toEqual(['s2', null])
  talk.press('fix')
  await turns()
  expect(of('session.delete')).toEqual([])
  talk.pick('s1')
  expect([...now(), talk.state().desk]).toEqual(['s1', 'fix', 3])
  talk.leave()
  tell(opened(LOOK, 4))
  expect(now()[0]).toBe('s1')
})
