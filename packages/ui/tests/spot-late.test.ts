/**
 * The window over an app that has not told of itself as it opens (`spot-touches.ts`): it is there at once by the app's name, and
 * what the person is at comes into it as the app tells, whatever they do in the window meanwhile. A message that went before
 * is of what they saw, and an app that never answers is said to be so.
 */
import { expect, test } from 'bun:test'

import type { Look } from '../src/spot/spot-port.ts'
import { SpotTalk } from '../src/spot/spot-talk.ts'
import { LOOK, machine, NOW, opened, says, shell, turns } from './support/spot.ts'

const LATE: Look = {
  text: '',
  window: '',
  late: true,
  spot: { ...LOOK.spot, window: { title: '', file: null, address: null }, path: [], fields: 0 },
}

/** The window opened over such an app, on that hold; `tells`: the app tells of itself, or, null, the person has left it. */
function over(desk: number, chat: string | null = null) {
  const at = machine()
  if (chat !== null) at.opens(chat)
  const { port, tell, called } = shell()
  const asked: PromiseWithResolvers<Look | null>[] = []
  const again = (id: number, any: boolean) => {
    called.push(`again ${id}${any ? ' any' : ''}`)
    const comes = Promise.withResolvers<Look | null>()
    asked.push(comes)
    return comes.promise
  }
  const talk = new SpotTalk(at.store, { ...port, again }, () => ['en'])
  tell({ ...opened(LATE, desk), now: { ...NOW, session: chat } })
  if (chat === null) at.answer()
  const tells = async (look: Look | null, nth = 0) => {
    asked[nth]?.resolve(look)
    await turns()
  }
  return { at, talk, tell, called, tells }
}

test('it opens by the app’s name, and takes the rest as the app tells', async () => {
  const { at, talk, called, tells } = over(4)
  expect(talk.state()).toMatchObject({ stage: 'open', desk: 4, look: LATE })
  expect(called).toContain('again 4 any')
  // Asked before the app has told: the message waits for what the person sees there.
  const brief = (await says(at, talk))()
  await tells(LOOK)
  expect(await brief).toContain('teh cat')
  expect(talk.state().look).toEqual(LOOK)
})

test('a chat they have gone to in it meanwhile has what the app tells too', async () => {
  const { talk, tells } = over(4)
  talk.anew()
  await tells(LOOK)
  expect(talk.state()).toMatchObject({ desk: 4, look: LOOK })
})

test('a question that was sent is of what they saw, though the window is folded by then', async () => {
  const { at, talk, tells } = over(4)
  const brief = await says(at, talk)
  expect(at.of('prompt')).toHaveLength(1)
  talk.leave()
  await tells(LOOK)
  expect(talk.state().look).toBeNull()
  // The page may ask for the message's text only after all that.
  expect(await brief()).toContain('teh cat')
})

const MINE: Look = { ...LOOK, text: 'private mail' }

test('a message has the app it was asked over, though the window is over another before its text is read', async () => {
  const { at, talk, tell, tells } = over(4)
  const first = await says(at, talk)
  // The next app answers at once, and a second message goes from there, behind the first.
  tell(opened({ ...LOOK, text: 'of the second' }, 5))
  const second = await says(at, talk)
  // They are at a third, where nothing was asked.
  tell(opened(MINE, 6))
  await tells(LOOK)
  expect(await first()).toContain('teh cat')
  expect(await second()).toContain('of the second')
  talk.leave()
  tell(opened(MINE, 7))
  const third = await says(at, talk)
  talk.leave()
  expect(await third()).toContain('private mail')
})

test('a chip no message went with says nothing of what stands there', async () => {
  const { talk, tell } = over(4)
  tell(opened(MINE, 5))
  expect(await talk.view('own')).toBeNull()
})

test('what comes late is not of a window that is over another app by then', async () => {
  const { talk, tell, tells } = over(4)
  tell(opened(LATE, 5))
  await tells({ ...LOOK, text: 'of the first' })
  expect(talk.state()).toMatchObject({ desk: 5, look: LATE })
  // The person has left the app: it is open still, and knows no more.
  await tells(null, 1)
  expect(talk.state()).toMatchObject({ stage: 'open', desk: 5, look: LATE })
})

test('an app that never answers is said to be so', async () => {
  const { called, tells } = over(4)
  await tells(LATE)
  expect(called).toContain('silent 4')
})

test('a chat that came along waits in the corner then, and one they have gone to says it itself', async () => {
  // An agent has been at work in it, and it stands there to be read.
  const along = over(4, 'old')
  along.at.tells('old', { turn: { state: 'running' } as never })
  along.tell({ ...opened(LATE, 5), now: { ...NOW, session: 'old' } })
  along.at.tells('old', { turn: { state: 'idle' } as never })
  expect(along.talk.state()).toMatchObject({ desk: 5, session: 'old', asked: 'own' })
  await along.tells(LATE, 1)
  expect(along.called).toContain('silent 5')
  const goes = over(4)
  goes.at.lists([{ id: 'old' }])
  goes.at.opens('old')
  goes.talk.pick('old')
  await goes.tells(LATE)
  expect(goes.called).not.toContain('silent 4')
  expect(goes.talk.state()).toMatchObject({ session: 'old', note: 'Mail does not answer' })
})

test('nothing of a person’s own gives way to that: words that are written, or a question on its way', async () => {
  const writes = over(4)
  writes.at.writes(String(writes.talk.state().session), 'What is')
  await writes.tells(LATE)
  expect(writes.called).not.toContain('silent 4')
  const asks = over(4)
  const brief = (await says(asks.at, asks.talk))()
  await asks.tells(LATE)
  expect(asks.called).not.toContain('silent 4')
  // It goes with the app's name, which is all there is.
  expect(await brief).toContain('Mail')
})
