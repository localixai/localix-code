/**
 * An app of the person's as their agent's one tab: read and filled in without a word, a press that
 * may send or pay done only once they agree, a menu's command by its path, and nothing of it reached
 * once the small window is shut.
 */
import { afterEach, expect, test } from 'bun:test'

import type { PagePort } from '@localix-code/hands'

import { dropHandsAsk, handsAskNow } from '@localix-code/ui'

import { nothingKnown } from '../src/host/spot/app-known.ts'
import { appPage } from '../src/host/spot/app-page.ts'
import { appWindow } from '../src/host/spot/app-window.ts'
import type { Asked } from './support/desk-shell.ts'
import { placesOf, SAFARI, shell } from './support/desk-shell.ts'
import type { SpotShell } from '../src/host/platform/tauri-spot.ts'

let said: string[] = []
afterEach(() => {
  said = []
})
const page = (at: SpotShell, answer: boolean, settings = false): PagePort =>
  appPage(
    at,
    { desk: 1, name: 'Safari', settings },
    (words) => {
      said.push(words)
      return Promise.resolve(answer)
    },
    nothingKnown(),
  )

test('a field is filled in without a word, and the outline has no browser’s controls', async () => {
  const at = shell()
  const app = page(at.port, false)
  const seen = await app.snapshot()
  expect(seen.bare).toBe(true)
  await app.act({ op: 'type', ref: 'e1', epoch: '1', value: 'Ada' })
  await app.act({ op: 'click', ref: 'e3', epoch: '1' })
  expect([said, at.of('act').length]).toEqual([[], 2])
})

test('a control the agent never read is not pressed, and nobody is asked about its ref', async () => {
  const at = shell()
  const press = page(at.port, true).act({ op: 'click', ref: 'e9', epoch: '1' })
  expect(press).rejects.toThrow('read the app again')
  expect([said, at.of('act')]).toEqual([[], []])
})

test('a control read in one call of the tool is asked about by its name in the next', async () => {
  const at = shell()
  const tools = appWindow(at.port, 's1', placesOf())
  await tools.call({ action: 'interact' })
  const pressed = tools.call({ action: 'interact', click: 'e2', asks: 'Send it?' })
  while (handsAskNow('s1') === null) await Promise.resolve()
  expect(handsAskNow('s1')?.words).toBe('Send it?\nPress “Send” in Safari')
  dropHandsAsk('s1')
  expect((await pressed).text).toContain('the person said no')
  expect(at.of('act')).toEqual([])
})

test('a menu’s command is found by its path', async () => {
  const at = shell()
  const app = page(at.port, false)
  const { elements } = await app.snapshot({ named: 'File › Export As…' })
  expect(elements.map(({ name }) => name)).toContain('File › Export As…')
  await app.act({ op: 'click', ref: elements[0]?.ref ?? '', epoch: 'menu' })
  expect(at.of('command')[0]).toEqual(['command', ['File', 'Export As…']])
  expect(at.of('commands')).toEqual([])
  expect(at.of('press-command')).toEqual([['press-command', { path: ['File', 'Export As…'] }]])
})

test('a menu command that is not where it was looked for is offered from the others', async () => {
  const tools = appWindow(shell().port, 's1', placesOf())
  const missed = await tools.call({ action: 'interact', click: 'File › Print Preview' })
  expect([missed.isError, missed.text.includes('"View › Print Preview"')]).toEqual([true, true])
})

test('an app’s own Back is pressed by its name, and a miss is an error', async () => {
  const at = shell()
  const tools = appWindow(at.port, 's1', placesOf())
  const back = await tools.call({ action: 'interact', click: 'back' })
  expect(back.text).toContain('Clicked "back" (e8).')
  expect(at.of('act')).toEqual([['act', { op: 'click', ref: 'e8', epoch: '1' }]])
  const forward = await tools.call({ action: 'interact', click: 'forward' })
  expect(forward.isError).toBe(true)
})

test('the whole text is read a part at a time, and a text looked for', async () => {
  const app = page(shell().port, true)
  expect(await app.read(4, 9)).toEqual({ text: 'the words', offset: 4, total: 19 })
  expect(await app.seek({ text: 'next' })).toEqual({ found: 'here', screens: 2 })
  expect((await app.seek({ text: 'words of' })).found).toBe('folded')
  expect((await app.seek({ text: 'nowhere' })).found).toBe('none')
})

test('the tool has the app as its one tab, and nothing once the window is shut', async () => {
  let app: typeof SAFARI | null = SAFARI
  const tools = appWindow(
    shell().port,
    's1',
    placesOf(() => app),
  )
  const { info } = tools
  const actions = JSON.stringify(info.inputSchema)
  expect(actions).not.toContain('"url"')
  expect(info.description).toContain('A password is never read')
  const read = await tools.call({ action: 'interact' })
  expect(read.text).toContain('button "Send" [e2]')
  expect(read.text).not.toContain('toolbar')
  expect((await tools.call({ action: 'list' })).text).toContain(
    'Safari (app) [shown]: the app this is about now, also `app`',
  )
  app = null
  const shut = await tools.call({ action: 'interact' })
  expect([shut.isError, shut.text.includes('no app is open')]).toEqual([true, true])
})

test('a wait is one question, which the desk answers as the words or a control come', async () => {
  const at = shell()
  expect(await page(at.port, true).waitFor('Light', 500)).toEqual({ shown: true, ms: 0 })
  expect(at.asked).toEqual([['around', { waits: 'Light', within: 500 }]])
})

test('a question is about one act, and stands beside it', async () => {
  const at = shell()
  const tools = appWindow(at.port, 's1', placesOf())
  const refused = async (input: Asked) => (await tools.call(input)).text
  const two = { action: 'interact', fill: { Name: 'Ada' }, click: 'Send', asks: 'Send it?' }
  expect(await refused(two)).toContain('does one thing')
  expect(await refused({ action: 'interact', asks: 'Send it?' })).toContain('does one thing')
  expect(await refused({ action: 'steps', steps: ['click Send'], asks: 'Send it?' })).toContain(
    'in the very step',
  )
  expect(at.of('act')).toEqual([])
  const steps = ['fill Name Ada', { click: 'Send', asks: 'Send\nit?' }]
  const sent = tools.call({ action: 'steps', steps })
  while (handsAskNow('s1') === null) await Promise.resolve()
  expect(handsAskNow('s1')?.words).toBe('Send it?\nPress “Send” in Safari')
  expect(at.of('act')).toHaveLength(1)
  dropHandsAsk('s1')
  expect((await sent).text).toContain('the person said no')
})

test('a call that is said to be the last is carried out as any other', async () => {
  const at = shell()
  const tools = appWindow(at.port, 's1', placesOf())
  const done = await tools.call({ action: 'interact', click: 'Next', last: true })
  expect([done.isError, at.of('act').length]).toEqual([false, 1])
})

test('a step but the last reads nothing, and its names are looked up as they are then', async () => {
  const at = shell()
  const tools = appWindow(at.port, 's1', placesOf())
  const steps = ['click Next', 'fill Name Ada', 'click e3']
  await tools.call({ action: 'interact' })
  const done = await tools.call({ action: 'steps', steps })
  expect(done.text).toContain('3. Safari: Clicked e3.')
  expect(at.asked.slice(1).map(([what, args]) => [what, (args as Asked)['named']])).toEqual([
    ['outline', 'Next'],
    ['act', undefined],
    ['outline', 'Name'],
    ['act', undefined],
    ['act', undefined],
    ['outline', undefined],
  ])
})

test('a step that only reads tells what it read, though more steps follow', async () => {
  const tools = appWindow(shell().port, 's1', placesOf())
  const steps = ['read app --in e1', 'click Next']
  const done = await tools.call({ action: 'steps', steps })
  const [first = '', second = ''] = done.text.split('2. Safari: ')
  expect(first).toContain('button "Send" [e2]')
  expect(second).toContain('Clicked "Next" (e3).')
})

test('the system’s own place is a tab, where an icon opens and a press is as in any app', async () => {
  const at = shell()
  const tools = appWindow(at.port, 's1', placesOf())
  expect((await tools.call({ action: 'list' })).text).toContain('system (app)')
  const read = await tools.call({ action: 'interact', tab: 'system' })
  expect(read.text).toContain('icon "Clock" [e1]')
  // The system's own question too: whether to answer it is the agent's to judge, and the mode's.
  await tools.call({ action: 'interact', tab: 'system', click: 'e2' })
  expect(handsAskNow('s1')).toBeNull()
  expect(at.of('act')).toHaveLength(1)
  const pressed = tools.call({
    action: 'interact',
    tab: 'system',
    click: 'Clear All',
    asks: 'Clear them?',
  })
  while (handsAskNow('s1') === null) await Promise.resolve()
  expect(handsAskNow('s1')?.words).toBe('Clear them?\nPress “Clear All” in macOS')
  dropHandsAsk('s1')
  expect((await pressed).text).toContain('the person said no')
  expect(at.of('act')).toHaveLength(1)
  await tools.call({ action: 'interact', tab: 'system', click: 'Clock' })
  expect(handsAskNow('s1')).toBeNull()
  expect(at.of('act')).toHaveLength(2)
  await tools.call({ action: 'steps', tab: 'system', steps: ['press Escape'] })
  expect(at.of('keys')).toEqual([['keys', { keys: ['Escape'], delay: 60, place: 'system' }]])
  const keyed = tools.call({
    action: 'interact',
    tab: 'system',
    keys: ['Return'],
    asks: 'Close it?',
  })
  while (handsAskNow('s1') === null) await Promise.resolve()
  dropHandsAsk('s1')
  expect((await keyed).text).toContain('the person said no')
  expect(at.of('keys')).toHaveLength(1)
  const saidOf = async (name: string) =>
    (await tools.call({ action: 'interact', tab: 'system', click: name })).text
  expect(await saidOf('at 640,380')).toContain('a place is of the app’s picture')
  expect(await saidOf('File › Print…')).toContain('the app’s own menu is in the tab `app`')
  const shot = await tools.call({ action: 'screenshot', tab: 'system' })
  expect(shot.text).toContain('Screenshot of the page (300x400).')
  expect(shot.text).not.toContain('A place in it')
})

test('the pointer rests at an edge of the screen, in the system’s own place alone', async () => {
  const at = shell()
  const tools = appWindow(at.port, 's1', placesOf())
  const done = await tools.call({ action: 'steps', steps: ['hover system bottom'] })
  expect(done.text).toContain('system: Pointed at "bottom"')
  expect(at.of('act')[0]?.[1]).toMatchObject({ op: 'hover', value: 'bottom', place: 'system' })
  const pressed = await tools.call({ action: 'interact', tab: 'system', click: 'top right' })
  expect([pressed.isError, pressed.text.includes('only rests')]).toEqual([true, true])
  expect(at.of('act')).toHaveLength(1)
  const app = await tools.call({ action: 'interact', tab: 'app', hover: 'bottom' })
  expect(app.text).toContain('no control is named "bottom"')
})

test('a picture is of the window alone, with nothing drawn on it', async () => {
  const at = shell()
  const done = await appWindow(at.port, 's1', placesOf()).call({ action: 'screenshot' })
  expect(done.images).toHaveLength(1)
  expect(at.of('picture')).toEqual([['picture', { place: 'app' }]])
})

test('a refusal says why, and only the head of a long window', async () => {
  const at = shell()
  const long = Array.from({ length: 200 }, (_, n) => `- button "Of many ${n}" [ref=e${n + 20}]`)
  const port = {
    ...at.port,
    ask: async (desk: number, what: string, args?: Asked) => {
      const reply = await at.port.ask(desk, what, args)
      return what === 'outline' ? { ...(reply as object), outline: long.join('\n') } : reply
    },
  }
  const tools = appWindow(port, 's1', placesOf())
  const missed = await tools.call({ action: 'interact', click: 'Nowhere' })
  expect(missed.text).toContain('no control is named "Nowhere"')
  expect(missed.text.length).toBeLessThan(2200)
  expect(missed.text).toMatch(/… \d+ more lines: `read` tells them/)
  // It has not read the rest, which it is told as it asks.
  expect((await tools.call({ action: 'interact' })).text).toContain('Of many 199')
  const again = await tools.call({ action: 'interact', click: 'Nowhere' })
  expect(again.text).toContain('no visible change')
})

test('a text of no control is looked for in the lists that draw only what is near', async () => {
  const at = shell()
  const app = page(at.port, true)
  expect(await app.seek({ text: 'all the' })).toEqual({ found: 'folded', screens: 0 })
  expect(at.of('seek')).toEqual([])
  await app.seek({ text: 'Item 8432', ref: 'e4', epoch: '1' })
  expect(at.of('seek')).toEqual([['seek', { text: 'Item 8432', ref: 'e4', epoch: '1' }]])
})
