/**
 * A command of the app's own menu, asked for by the name the app gives it in whatever language, is done with no
 * agent; what is not one command for sure is left to the agent, and nothing of the menu is sent anywhere.
 */
import { expect, test } from 'bun:test'

import { deedIn } from '../src/spot/deed-words.ts'
import { nativeIn, nativeLike } from '../src/spot/native.ts'
import { SpotTalk } from '../src/spot/spot-talk.ts'
import { LOOK, machine, opened, says, shell, turns } from './support/spot.ts'

const command = (path: string, on = true) => ({ path: path.split(' › '), keys: '', on })
const MENU = [
  command('File › New Private Window'),
  command('File › Export as PDF…'),
  command('File › Save', false),
  command('Format › Font › Bold'),
  command('Table › Bold'),
  command('Файл › Экспортировать в PDF…'),
  command('文件 › 新建窗口'),
]
const said = (text: string) => nativeIn(text, MENU)?.path.join(' › ') ?? null

test('a command is found by the name its app gives it, in the app’s own language', () => {
  expect(said('New private window.')).toBe('File › New Private Window')
  expect(said('Can you export as PDF, please?')).toBe('File › Export as PDF…')
  expect(said('Экспортировать в PDF')).toBe('Файл › Экспортировать в PDF…')
  expect(said('新建窗口')).toBe('文件 › 新建窗口')
})

test('one that is off, one of two, or more than a name is nobody’s here', () => {
  for (const text of ['Save', 'Bold', 'Export as PDF and send it', 'window', ''])
    expect([text, said(text)]).toEqual([text, null])
  expect(said('Font bold')).toBe('Format › Font › Bold')
})

const SAFARI =
  'New Window|New Private Window|New Tab|Close Window|Close Tab|Open File…|Settings…|New Folder|New File'
    .split('|')
    .map((name) => command(`File › ${name}`))
const like = (text: string) => nativeLike(text, SAFARI)?.path.at(-1) ?? null

test('a command is meant by the words people have for it', () => {
  for (const [text, name] of [
    ['New private page.', 'New Private Window'],
    ['New private windows.', 'New Private Window'],
    ['Open a new incognito window, please', 'New Private Window'],
    ['Open a private tab', 'New Private Window'],
    ['Preferences', 'Settings…'],
    ['Create a new directory', 'New Folder'],
    ['Open the file', 'Open File…'],
    ['Open a document', 'Open File…'],
  ] as const)
    expect([text, like(text)]).toEqual([text, name])
})

test('where two may be meant, or the words say something else, none is chosen', () => {
  for (const text of ['New page', 'Close this page', 'Read the private page', 'Page', ''])
    expect([text, like(text)]).toEqual([text, null])
})

test('the menu is read once for the app under the window, and a command is given there', async () => {
  const at = machine()
  const { port, tell, called } = shell()
  let reads = 0
  const commands = () => ((reads += 1), Promise.resolve(MENU))
  const talk = new SpotTalk(at.store, { ...port, commands }, () => ['en'])
  tell(opened())
  at.answer()
  await turns()
  expect([reads, talk.state().native]).toEqual([1, MENU])
  // Another chat over the same app.
  talk.anew()
  expect([reads, talk.state().native]).toEqual([1, MENU])
  const [first] = MENU
  if (first === undefined) throw new Error('no command')
  await talk.native.choose(first)
  expect(called).toContain('choose File › New Private Window')
  expect(talk.state().note).toBe('Chose “File › New Private Window”')
  expect(at.of('prompt')).toEqual([])
  expect(await (await says(at, talk))()).not.toContain('Private')
  tell({ kind: 'closed' })
  expect(talk.state().native).toEqual([])
})

const recent = () => Promise.resolve([command('File › Open Recent › private.pdf')])

test('a shortcut asked for is looked up in the window, and no path of the menu goes to an agent', async () => {
  const at = machine()
  const { port, tell } = shell()
  const talk = new SpotTalk(at.store, { ...port, commands: recent }, () => ['en'])
  tell(opened())
  at.answer()
  const asked = deedIn('What is the shortcut?', ['command'])
  if (asked === null) throw new Error('it is no button’s')
  talk.press(asked)
  await turns()
  expect(at.of('prompt')).toEqual([])
  const { finds } = talk.state()
  expect(finds).not.toBeNull()
  finds?.asked()
  expect(talk.state().finds).toBeNull()
})

const refuses = () => Promise.reject(new Error('"Save" is off now'))

test('what the app does not take is said', async () => {
  const at = machine()
  const { port, tell } = shell()
  const talk = new SpotTalk(at.store, { ...port, choose: refuses }, () => ['en'])
  tell(opened())
  at.answer()
  await talk.native.choose(command('File › Save'))
  expect(talk.state().note).toBe('Not done: "Save" is off now')
})

test('as another app comes in front on the same hold its own menu is read, and not the one before', async () => {
  const at = machine()
  const { port, tell } = shell()
  const menus = [MENU, [command('File › New Note')]]
  const commands = () => Promise.resolve(menus.shift() ?? [])
  const notes = { ...LOOK, spot: { ...LOOK.spot, app: { id: 'com.apple.Notes', name: 'Notes' } } }
  const where = () => Promise.resolve(notes)
  const talk = new SpotTalk(at.store, { ...port, commands, where }, () => ['en'])
  tell(opened())
  at.answer()
  await turns()
  await talk.places.moved('s1', 1)
  await turns()
  expect(talk.state().native.map(({ path }) => path.at(-1))).toEqual(['New Note'])
})
