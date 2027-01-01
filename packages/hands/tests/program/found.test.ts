/** What a program finds by the words it uses for a thing: a kind, a name, the words in it; in the dialog that lies over a window; in the menus; and what a press on mere words is a press on. */
import { expect, test } from 'bun:test'

import type { App } from '../support/chat-app.ts'
import { programsOver } from '../support/chat-app.ts'

type Raw = Readonly<Record<string, unknown>>

const over = (tree: readonly Raw[]) => {
  const acts: string[] = []
  const app: App = {
    tree: () => tree,
    does: ({ op, ref, value }) => {
      acts.push([op, ref, value].filter((part) => part !== undefined).join(' '))
      return undefined
    },
  }
  const { run, told } = programsOver({ Pages: app })
  return { acts, told, said: async (program: string) => (await run(program)).report }
}

test('a word is a kind of thing, or what one is called, the likelier first', async () => {
  const { said } = over([
    { r: 'button', n: 'Options', e: 'e1' },
    { r: 'combobox', n: 'Country', e: 'e2', k: [{ r: 'option', n: 'Greece', e: 'e3' }] },
    { r: 'tab', n: 'Text', e: 'e4' },
    { r: 'text', n: 'Meet me tomorrow' },
  ])
  expect(await said("[has('Options'), one('Options').role, one('Text').role]")).toBe(
    'true\nbutton\ntab',
  )
  expect(await said("all('options').map((one) => one.name)")).toBe('Greece')
  expect(
    await said("[all('row').length, has('row'), has('tomorrow'), all('AXButton').length]"),
  ).toBe('0\nfalse\ntrue\n1')
})

test('while a dialog lies over a window it is what is meant, and all there is can still be read', async () => {
  const under = [
    { r: 'button', n: 'Done', e: 'e1' },
    { r: 'row', n: 'Trip', e: 'e2' },
  ]
  const { said, acts } = over([...under, { r: 'button', n: 'Done', e: 'e9', d: true }])
  await said("click({ role: 'button', name: /^Done$/ }); one('Done').click()")
  expect(acts).toEqual(['click e9', 'click e9'])
  expect(await said("[has('Trip'), all('Done').length, all('row').length]")).toBe('false\n2\n1')
  const loose = over([...under, { r: 'button', n: 'Done', e: 'e9', d: true, l: true }])
  await loose.said("one('Trip').click(); one('Done').click()")
  expect(loose.acts).toEqual(['click e2', 'click e9'])
})

test('a press on words that are only read is one on what they stand in', async () => {
  const { said, acts } = over([
    { r: 'row', n: '', e: 'e1', k: [{ r: 'group', e: 'e5', k: [{ r: 'text', n: '2 unread' }] }] },
    { r: 'text', n: 'unread mail is kept' },
  ])
  await said('all({ name: /^2 unread/ })[1].click()')
  expect(acts).toEqual(['click e1'])
  expect(await said("one('unread mail').click()")).toContain(
    'is only read: nothing is done with it',
  )
})

test('whether a menu has a command is asked by its path', async () => {
  const { said } = over([{ r: 'button', n: 'File', e: 'e1' }])
  expect(
    await said("[has('File › Export As…'), has('File > Export As'), has('File › Print…')]"),
  ).toBe('true\ntrue\nfalse')
})

test('a form is filled in by one line, and its window is read once for all of it', async () => {
  const { said, acts, told } = over([
    { r: 'textbox', n: 'Full name', e: 'e1', v: '' },
    { r: 'textbox', n: 'E-mail', e: 'e2', v: '' },
    { r: 'combobox', n: 'Country', e: 'e3', v: '' },
    { r: 'checkbox', n: 'I accept the terms', e: 'e4' },
    { r: 'textbox', n: 'Pieces', e: 'e5', v: '1' },
  ])
  const report = await said(
    "fill({ 'Full name': 'Ada', 'e-mail': 'ada@example.com', Country: 'Greece', 'I accept': true, Pieces: 3 })",
  )
  expect(acts).toEqual([
    'type e1 Ada',
    'type e2 ada@example.com',
    'type e3 Greece',
    'type e4 true',
    'type e5 3',
  ])
  expect(told.trees).toBe(1)
  expect(report).toContain('Done: 5.')
  expect(await said("fill({ 'Full name': 'Ada', Nothing: 'x' })")).toContain(
    'no control is named "Nothing"',
  )
})

test('a thing is brought into sight by all that it may be named by for a press', async () => {
  const { said } = over([
    { r: 'button', n: 'Clock Options…', e: 'e1' },
    { r: 'text', n: 'Display the time with seconds' },
    { r: 'switch', n: 'Display the time with seconds', e: 'e2', s: ['checked'] },
  ])
  expect(
    await said(
      "[find(/clock options/i), find({ role: 'switch', name: /seconds/ }), find('Clock')]",
    ),
  ).toBe('true\ntrue\ntrue')
  expect(await said("if (!find(/calendar/i)) 'not there'")).toBe('not there')
  expect(await said('find(/calendar/i)')).toContain('there is no /calendar/i')
  // Words that only stand beside a switch are neither on nor off.
  expect(await said("all(/seconds/).map(({ role, on }) => role + ' ' + on)")).toBe(
    'text undefined\nswitch true',
  )
})
