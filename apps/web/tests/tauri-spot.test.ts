/**
 * The small window over the shell's commands and events: where the person is parsed as it is told, a
 * picture that may not be taken told apart from one there is not, an idea kept with its day and
 * page, and what cannot be read said and never drawn.
 */
import { expect, test } from 'bun:test'

import type { SpotTold } from '@localix-code/ui'

import type { ShellCalls } from '../src/host/platform/port.ts'
import { tauriSpot } from '../src/host/platform/tauri-spot.ts'

const LOOK = {
  text: 'Helo',
  window: '7',
  spot: {
    app: { id: 'com.apple.Safari', name: 'Safari' },
    window: { title: 'Ticket', file: null, address: 'https://shop.example/t/1' },
    path: [{ part: 'line', name: 'Comment', value: 'Helo', can: ['write'] }],
    chosen: { text: '', editable: true, files: [], rows: 0 },
    fields: 1,
  },
}
const NOW = { project: '/w/shop', folder: '/w/shop', harness: null, options: [] }

function shell(answer: (command: string) => Promise<unknown> = () => Promise.resolve(null)) {
  const asked: (readonly [string, unknown])[] = []
  const hearers = new Map<string, (payload: unknown) => void>()
  const warned: string[] = []
  const calls: ShellCalls = {
    invoke: (command, args) => {
      asked.push([command, args ?? null])
      return answer(command)
    },
    listen: async (event, heard) => {
      hearers.set(event, heard)
      return () => void hearers.delete(event)
    },
  }
  const spot = tauriSpot(calls, (text) => warned.push(text))
  const tell = (name: string, payload?: unknown) => hearers.get(`anywhere://${name}`)?.(payload)
  return { spot, asked, warned, hearers, tell }
}

const turns = async () => {
  for (let at = 0; at < 6; at += 1) await Promise.resolve()
}

test('what the shell tells is heard until stopped, once the page says it hears', async () => {
  const { spot, asked, tell, hearers } = shell()
  const heard: SpotTold[] = []
  const stop = spot.hear((told) => heard.push(told))
  await turns()
  expect(asked).toEqual([['anywhere_hears', null]])
  tell('opened', { look: LOOK, now: NOW, desk: 1, from: null, asked: true })
  tell('refused', { why: 'closed' })
  tell('unopened')
  tell('pointed', { is: true })
  tell('closed')
  expect(heard.map(({ kind }) => kind)).toEqual([
    'opened',
    'refused',
    'unopened',
    'pointed',
    'closed',
  ])
  const [first] = heard
  expect(first?.kind === 'opened' ? first.look.spot.app.name : '').toBe('Safari')
  stop()
  await turns()
  expect(hearers.size).toBe(0)
})

test('an app that has not told of itself as the window opens is said to be late', async () => {
  const { spot, tell } = shell()
  const late: unknown[] = []
  spot.hear((told) => late.push(told.kind === 'opened' && told.look.late))
  await turns()
  for (const look of [{ ...LOOK, late: true }, LOOK])
    tell('opened', { look, now: NOW, desk: 1, from: null, asked: true })
  expect(late).toEqual([true, false])
})

test('what cannot be read is said and never told to the page', async () => {
  const { spot, tell, warned } = shell()
  const heard: SpotTold[] = []
  spot.hear((told) => heard.push(told))
  await turns()
  tell('opened', { look: { text: 1 }, now: NOW, desk: 1, from: null, asked: true })
  tell('refused', { why: 'no such reason' })
  expect(heard).toEqual([])
  expect(warned).toEqual([
    'anywhere://opened could not be read',
    'anywhere://refused could not be read',
  ])
})

test('the app is looked at again as the person has touched it, and may have nothing new', async () => {
  const answers: unknown[] = []
  const { spot, tell } = shell(() => Promise.resolve(answers.shift() ?? null))
  const heard: SpotTold[] = []
  spot.hear((told) => heard.push(told))
  await turns()
  tell('touched', { desk: 1 })
  expect(heard).toEqual([{ kind: 'touched', desk: 1 }])
  answers.push(LOOK, null)
  expect((await spot.again(1, false))?.text).toBe('Helo')
  expect(await spot.again(1, true)).toBeNull()
})

test('a picture the system does not allow is told apart from one there is not', async () => {
  const taken = shell(() => Promise.resolve('anBlZw=='))
  expect(await taken.spot.shot(1)).toEqual({ kind: 'shot', mime: 'image/jpeg', data: 'anBlZw==' })
  // oxlint-disable-next-line prefer-promise-reject-errors
  const refused = shell(() => Promise.reject('sees'))
  expect(await refused.spot.shot(1)).toEqual({ kind: 'sees' })
  expect(refused.warned).toEqual([])
  const failed = shell(() => Promise.reject(new Error('gone')))
  expect(await failed.spot.shot(1)).toEqual({ kind: 'unseen' })
  expect(failed.warned).toEqual(['anywhere_shot: Error: gone'])
})

test('the words round the place and the app’s commands are asked of the desk', async () => {
  const words = { before: 'a', after: 'b', page: 'a b' }
  const near = shell(() => Promise.resolve(words))
  expect(await near.spot.around(1)).toEqual(words)
  expect(near.asked).toEqual([
    ['anywhere_ask', { desk: 1, what: 'around', args: { most: 12_000 } }],
  ])
  const unread = await shell(() => Promise.resolve({}))
    .spot.around(1)
    .catch(String)
  expect(unread).toBe('Error: around could not be read')
})

test('an idea is kept with its day, and with its page where it has one', async () => {
  const { spot, asked } = shell(() => Promise.resolve({ file: '/w/ideas/a.md', again: false }))
  const idea = {
    category: 'feature',
    priority: 'P1',
    area: '',
    title: 'A',
    thought: 'B',
  } as const
  await spot.keep('/w/shop', idea, 'https://shop.example/t/1')
  await spot.keep('/w/shop', idea, 'Notes')
  const sent = asked.map(([, args]) => (args as { idea: Record<string, string> }).idea)
  expect(sent.map(({ place, page }) => [place, page])).toEqual([
    ['shop.example', 'https://shop.example/t/1'],
    ['Notes', ''],
  ])
  expect(sent[0]?.['date']).toMatch(/^\d{4}-\d\d-\d\d$/)
})

test('one command of the app’s menu is asked for by its path, and no other menu', async () => {
  const items = [{ path: ['File', 'Export As…'], keys: '', on: true }]
  const { spot, asked } = shell(() => Promise.resolve({ items }))
  expect(await spot.command(1, ['File', 'Export As…'])).toEqual(items)
  const args = { path: ['File', 'Export As…'] }
  expect(asked).toEqual([['anywhere_ask', { desk: 1, what: 'commands', args }]])
})
