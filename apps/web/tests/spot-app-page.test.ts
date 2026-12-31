/**
 * An app of the person's as a page the hands act in: read and filled in without a word, a menu's command by its
 * path, its text and what is waited for as the desk tells them.
 */
import { afterEach, expect, test } from 'bun:test'

import type { PagePort } from '@localix-code/hands'

import type { SpotShell } from '../src/host/platform/tauri-spot.ts'
import { nothingKnown } from '../src/host/spot/app-known.ts'
import { appPage } from '../src/host/spot/app-page.ts'
import { SAFARI, shell } from './support/desk-shell.ts'

let said: string[] = []
afterEach(() => {
  said = []
})
const page = (at: SpotShell, answer: boolean): PagePort =>
  appPage(at, SAFARI, (words) => (said.push(words), Promise.resolve(answer)), nothingKnown())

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

test('the whole text is read a part at a time, and a text looked for', async () => {
  const app = page(shell().port, true)
  expect(await app.read(4, 9)).toEqual({ text: 'the words', offset: 4, total: 19 })
  expect(await app.seek({ text: 'next' })).toEqual({ found: 'here', screens: 2 })
  expect((await app.seek({ text: 'words of' })).found).toBe('folded')
  expect((await app.seek({ text: 'nowhere' })).found).toBe('none')
})

test('a wait is one question, which the desk answers as the words or a control come', async () => {
  const at = shell()
  expect(await page(at.port, true).waitFor('Light', 500)).toEqual({ shown: true, ms: 0 })
  expect(at.asked).toEqual([['around', { waits: 'Light', within: 500 }]])
})

test('a text of no control is looked for in the lists that draw only what is near', async () => {
  const at = shell()
  const app = page(at.port, true)
  expect(await app.seek({ text: 'all the' })).toEqual({ found: 'folded', screens: 0 })
  expect(at.of('seek')).toEqual([])
  await app.seek({ text: 'Item 8432', ref: 'e4', epoch: '1' })
  expect(at.of('seek')).toEqual([['seek', { text: 'Item 8432', ref: 'e4', epoch: '1' }]])
})

test('the desk is asked to wait for whole milliseconds, however little is left', async () => {
  const at = shell()
  const app = page(at.port, false)
  await app.changed?.(249.3)
  await app.waitFor('Sent', 1004.9999)
  expect(at.of('around').map(([, args]) => args)).toEqual([
    { waits: '', within: 250 },
    { waits: 'Sent', within: 1005 },
  ])
})
