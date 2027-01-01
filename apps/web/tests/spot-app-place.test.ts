/**
 * A place of the last picture as what is done there: the control under it, asked about as that where the agent
 * wants it, and where there is none the place itself.
 */
import { afterEach, expect, test } from 'bun:test'

import type { SpotShell } from '../src/host/platform/tauri-spot.ts'
import { nothingKnown } from '../src/host/spot/app-known.ts'
import { appPage } from '../src/host/spot/app-page.ts'
import type { Asked } from './support/desk-shell.ts'
import { SAFARI, shell } from './support/desk-shell.ts'

let said: string[] = []
afterEach(() => {
  said = []
})

const PICTURE = { width: 1200, height: 800 }
const seen = () => ({ ...nothingKnown(), picture: PICTURE })
const AT = { x: 640, y: 380, ...PICTURE }
const click = (ref: string) => ({ op: 'click', ref, epoch: '1' }) as const

test('a place of the picture is the control under it, pressed and asked about as that', async () => {
  const at = shell([{ ref: 'e2', role: 'button', name: 'Send' }])
  const asks = (yes: boolean) => (words: string) => (said.push(words), Promise.resolve(yes))
  const no = appPage(at.port, SAFARI, asks(false), seen())
  no.asks?.('Send it?')
  expect(no.act(click('at 640,380'))).rejects.toThrow('the person said no')
  expect(at.of('act')).toEqual([])
  const yes = appPage(at.port, SAFARI, asks(true), seen())
  yes.asks?.('Send it?')
  expect(await yes.act(click('at 640,380'))).toEqual({
    on: 'button “Send”',
  })
  expect(said).toEqual(Array(2).fill('Send it?\nPress “Send” in Safari'))
  expect(at.of('outline')).toEqual([
    ['outline', { at: AT }],
    ['outline', { at: AT }],
    // Once they have said yes it is looked at again: another may stand there by then.
    ['outline', { within: 'e2' }],
  ])
  expect(at.of('act')).toEqual([['act', { op: 'click', ref: 'e2', epoch: '1', asked: true }]])
})

test('a place with no control is pressed, and only a pointer goes there', async () => {
  const at = shell([])
  const asks = (words: string) => (said.push(words), Promise.resolve(true))
  const app = appPage(at.port, SAFARI, asks, seen())
  expect(await app.act(click('at 640,380'))).toEqual({ on: 'a place with no name' })
  await app.act(click('at 640,380'))
  expect(said).toEqual([])
  expect(at.of('act')).toEqual([1, 2].map(() => ['act', { op: 'click', at: AT }]))
  const typed = app.act({ op: 'type', ref: 'at 640,380', epoch: '1', value: 'Ada' })
  expect(typed).rejects.toThrow('no control stands there')
  const dropped = app.act({ op: 'drag', ref: 'e1', epoch: '1', value: 'at 640,380' })
  expect(dropped).rejects.toThrow('no control stands there')
  expect(at.of('act').length).toBe(2)
})

test('a control that has come under a place meanwhile is pressed as any other', async () => {
  const over: object[] = []
  const at = shell(over)
  const port = {
    ...at.port,
    ask: (desk: number, what: string, args: Asked = {}) => {
      const reply = at.port.ask(desk, what, args)
      if (what !== 'act' || args['at'] === undefined) return reply
      over.push({ ref: 'e2', role: 'button', name: 'Send' })
      return Promise.reject(new Error('stale: a control has come there: name the place again'))
    },
  } as SpotShell
  const asks = (words: string) => (said.push(words), Promise.resolve(true))
  const known = seen()
  expect((await appPage(port, SAFARI, asks, known).act(click('at 640,380'))).on).toBe(
    'button “Send”',
  )
  expect(said).toEqual([])
})

test('a place needs a picture the agent has seen', async () => {
  const at = shell()
  const press = appPage(at.port, SAFARI, () => Promise.resolve(true), nothingKnown()).act(
    click('at 640,380'),
  )
  expect(press).rejects.toThrow('take a `screenshot` first')
  expect(at.asked).toEqual([])
})

test('a yes to a bare place is to nothing that has come there since', async () => {
  const over: object[] = []
  const at = shell(over)
  const port = {
    ...at.port,
    ask: (desk: number, what: string, args: Asked = {}) => {
      const reply = at.port.ask(desk, what, args)
      if (what !== 'act' || args['at'] === undefined) return reply
      over.push({ ref: 'e2', role: 'button', name: 'Send' })
      return Promise.reject(new Error('stale: a control has come there: name the place again'))
    },
  } as SpotShell
  const app = appPage(port, SAFARI, () => Promise.resolve(true), seen())
  app.asks?.('Close the panel?')
  expect(app.act(click('at 640,380'))).rejects.toThrow('a control has come there')
  await Bun.sleep(0)
  expect(at.of('act')).toHaveLength(1)
})
