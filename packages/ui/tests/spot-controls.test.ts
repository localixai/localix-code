/**
 * What stands in the window under Wing is pressed as its name is said: at once and with no message. What is no control's
 * name is the agent's, and so is a bare yes; no word is lost.
 */
import { expect, test } from 'bun:test'

import type { SpotPort } from '../src/spot/spot-port.ts'
import { SpotTalk } from '../src/spot/spot-talk.ts'
import { namesIn } from '../src/voice/spoken-words.ts'
import { machine, opened, shell, turns } from './support/spot.ts'

/** The window over an app that has the buttons `there`; `press`: another. */
function over(
  there: readonly string[],
  press?: NonNullable<SpotPort['press']>,
  commands?: SpotPort['commands'],
) {
  const at = machine()
  const { port, tell, called } = shell()
  const asked: string[] = []
  const only: NonNullable<SpotPort['press']> = (_desk, _app, name) => {
    asked.push(name)
    return Promise.resolve(there.find((one) => one.toLowerCase() === name) ?? null)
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
  expect(asked).toEqual(['thanks a lot'])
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

test('left before it is known that there is none, the words stand in the field again', async () => {
  const { promise, resolve } = Promise.withResolvers<string | null>()
  const { at, tell, says } = over([], () => promise)
  const pressed = says('Subscribe')
  tell({ kind: 'closed' })
  resolve(null)
  expect(await pressed).toBe(true)
  expect([at.of('prompt'), at.written('s1')]).toEqual([[], 'Subscribe'])
})
