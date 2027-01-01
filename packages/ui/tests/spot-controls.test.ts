/**
 * What stands in the window under Wing is pressed as its name is said: at once and with no message. What is no control's
 * name is the agent's, and so is a bare yes; no word is lost.
 */
import { expect, test } from 'bun:test'

import type { Look, SaidName, SpotPort } from '../src/spot/spot-port.ts'
import { SpotTalk } from '../src/spot/spot-talk.ts'
import { namesIn } from '../src/voice/spoken-words.ts'
import { LOOK, machine, NOW, opened, says as sends, shell, turns } from './support/spot.ts'

/** The window over an app that has the buttons `there`; `press`: another. */
function over(
  there: readonly string[],
  press?: NonNullable<SpotPort['press']>,
  commands?: SpotPort['commands'],
) {
  const at = machine()
  const { port, tell, called } = shell()
  const asked: SaidName[] = []
  const only: NonNullable<SpotPort['press']> = (_desk, _app, said) => {
    asked.push(said)
    const one = said.names.map((name) => there.find((each) => each.toLowerCase() === name))
    return Promise.resolve(one.find((each) => each !== undefined) ?? null)
  }
  const talk = new SpotTalk(
    at.store,
    {
      ...port,
      press: press ?? only,
      commands: commands ?? port.commands,
    },
    () => ['en'],
  )
  tell(opened())
  at.answer()
  return { at, talk, tell, called, asked, says: talk.controls.named }
}

test('a button is pressed by its name, however it is asked for', async () => {
  for (const said of ['Subscribe.', 'Press the Subscribe button, please', 'click on Subscribe']) {
    const { talk, called, says } = over(['Subscribe'])
    expect([said, await says(said), talk.state().note]).toEqual([
      said,
      true,
      'Pressed “Subscribe” in Mail',
    ])
    expect(called).toContain('where 1')
  }
})

test('all it may be called goes in one question, and one that was not pressed ends it', async () => {
  const asked: SaidName[] = []
  const { called, talk, says } = over([], (_desk, _app, said) => {
    asked.push(said)
    return Promise.reject(new Error('covered: "Sign in" lies over it, and takes the press'))
  })
  expect(await says('Buy now')).toBe(false)
  // Asked for one by one, "Buy" would be pressed in its place.
  expect(asked).toEqual([{ names: ['buy now', 'buy'], asks: false }])
  expect(talk.state().note ?? '').not.toContain('Pressed')
  expect(called.some((one) => one.startsWith('warn'))).toBe(true)
})

test('a name that has a polite word in it is that button’s, and no other’s', async () => {
  const { talk, says } = over(['Buy', 'Buy now', 'Not now'])
  await says('Buy now')
  expect(talk.state().note).toBe('Pressed “Buy now” in Mail')
  await says('Not now.')
  expect(talk.state().note).toBe('Pressed “Buy now” in Mail')
  await says('Press not now')
  expect(talk.state().note).toBe('Pressed “Not now” in Mail')
  expect(namesIn('Подписаться')).toEqual(['подписаться'])
})

test('what is no control’s name is the agent’s; a long wish and a bare yes are not looked for', async () => {
  const { asked, says } = over(['Yes'])
  expect(await says('Thanks a lot')).toBe(false)
  expect(says('Find me the cheapest flight to Berlin in May')).toBeNull()
  expect(says('Yes.')).toBeNull()
  expect(asked).toEqual([{ names: ['thanks a lot'], asks: false }])
  expect(await says('Press yes')).toBe(true)
})

const hasPrivate = () =>
  Promise.resolve([{ path: ['File', 'New Private Window'], keys: '', on: true }])

test('a command of the menu by other words is chosen once nothing there has the name', async () => {
  const by = over(['New private page'], undefined, hasPrivate)
  await turns()
  expect(await by.says('New private page')).toBe(true)
  expect(by.called).not.toContain('choose File › New Private Window')
  expect(await by.says('New private windows.')).toBe(true)
  expect(by.called).toContain('choose File › New Private Window')
  expect(by.at.of('prompt')).toEqual([])
})

const closes = () => Promise.resolve([{ path: ['File', 'Close Window'], keys: '', on: true }])

test('a name that was found and could not be pressed chooses no command by other words in its place', async () => {
  const by = over([], () => Promise.reject(new Error('it moved')), closes)
  await turns()
  // A window is a tab by other words, and what was said is the agent's.
  expect(await by.says('Close Tab')).toBe(false)
  expect(by.called).not.toContain('choose File › Close Window')
})

test('left before it is known that there is none, the words stand in the field again', async () => {
  const { promise, resolve } = Promise.withResolvers<string | null>()
  const { at, tell, says } = over([], () => promise)
  const pressed = says('Subscribe')
  tell({ kind: 'closed' })
  resolve(null)
  expect(await pressed).toBe(true)
  expect([at.of('prompt'), at.written('s1')]).toEqual([[], 'Subscribe'])
})

test('a press that is looked after late takes nothing of the place the window is over by then', async () => {
  const at = machine()
  const { port, tell, called } = shell()
  const brought = Promise.withResolvers<Look>()
  const talk = new SpotTalk(
    at.store,
    { ...port, press: () => Promise.resolve('More'), where: () => brought.promise },
    () => ['en'],
  )
  tell(opened())
  at.answer()
  await sends(at, talk)
  expect(await talk.controls.named('More')).toBe(true)
  const second = { ...LOOK, text: 'second' }
  tell({ ...opened(second, 2), now: { ...NOW, session: 's1' } })
  called.length = 0
  brought.resolve(LOOK)
  await turns()
  expect(talk.state()).toMatchObject({ session: 's1', desk: 2, look: { text: 'second' } })
  expect(called).not.toContain('release 2')
  const text = await (await sends(at, talk))()
  expect(text).toContain('second')
  expect(text).not.toContain('teh cat')
})

test('a question is told as one: a control may be called by it, and its words ask for no press', async () => {
  const { asked, says } = over(['Forgot password'])
  expect(await says('Forgot password?')).toBe(true)
  expect(await says('可以删除？')).toBe(false)
  expect(asked.map(({ asks }) => asks)).toEqual([true, true])
})
