/**
 * What a program names and what is taken for it: a button by its whole name however it is asked for, a field though its sign is written otherwise, a form's fields all at once, and what
 * was read of one app never for another.
 */
import { expect, test } from 'bun:test'

import type { ProbeAct } from '../../src/index.ts'
import type { App } from '../support/chat-app.ts'
import { chatApp, programsOver } from '../support/chat-app.ts'
import { notesApp } from '../support/notes-app.ts'

type Raw = Readonly<Record<string, unknown>>

/** A window of those controls, that keeps what is written into them. */
function windowOf(all: readonly Raw[], more: () => readonly Raw[] = () => []) {
  const values = new Map<string, string>()
  const acts: ProbeAct[] = []
  const app: App = {
    tree: () =>
      [...all, ...more()].map((one) => ({ ...one, v: values.get(String(one['e'])) ?? one['v'] })),
    does: (act) => {
      acts.push(act)
      if (act.value !== undefined) values.set(act.ref, act.value)
      return undefined
    },
  }
  return { app, acts, values }
}
const button = (n: string, e: string): Raw => ({ r: 'button', n, e })
const field = (n: string, e: string): Raw => ({ r: 'textbox', n, e })

test('a button is not another one whose name begins so, however it is asked for', async () => {
  const at = windowOf([
    button('Delete All', 'e7'),
    button('Inbox (3)', 'e8'),
    field('Message', 'e9'),
  ])
  const { run } = programsOver({ X: at.app })
  for (const line of [
    "click({ role: 'button', name: 'Delete' })",
    "click({ name: 'Delete' })",
    "one({ role: 'button', name: 'Delete' }).click()",
    "one('Delete').click()",
  ]) {
    const { missed } = await run(line)
    expect([line, missed, at.acts]).toEqual([line, true, []])
  }
  expect((await run("print(all({ role: 'button', name: 'Delete' }).length)")).report).toBe('1')
  await run("click({ role: 'button', name: 'Inbox' }); one(/^Delete/).click()")
  expect(at.acts.map(({ ref }) => ref)).toEqual(['e8', 'e7'])
})

test('a field is not one that only holds those words', async () => {
  const at = windowOf([{ ...field('Message', 'e9'), v: 'Boris' }, field('Title', 'e10')])
  const { run } = programsOver({ X: at.app })
  expect((await run("fill({ role: 'field', name: 'Boris' }, 'x')")).missed).toBe(true)
  await run("fill({ role: 'field', name: 'title' }, 'x')")
  expect(at.acts.map(({ ref }) => ref)).toEqual(['e10'])
})

test('a pattern is of what a thing is called before what stands in it', async () => {
  const at = windowOf([
    { r: 'combobox', n: 'Country', e: 'e1', v: 'Choose…' },
    { r: 'combobox', n: 'City', e: 'e2', v: 'Choose a country first' },
  ])
  const { run } = programsOver({ X: at.app })
  expect((await run("fill(/country/i, 'Greece'); print(all(/country/i).length)")).report).toBe('1')
  expect(at.acts.map(({ ref }) => ref)).toEqual(['e1'])
  // What only stands in one is found by that where nothing is called so.
  expect((await run('print(one(/first/).name)')).report).toBe('City')
})

test('a part is named by what it is, and a menu by a pattern; what came to nothing is said to have', async () => {
  const at = windowOf([
    { r: 'form', n: '', e: 'e3', k: [field('Full name', 'e1')] },
    { r: 'tab', n: 'Order form', e: 'e42' },
  ])
  const { run } = programsOver({ X: at.app })
  expect((await run("print(text('form'))")).report).toBe('Full name')
  expect((await run('print(menu(/export/i).join())')).report).toBe('File › Export As…')
  const { report } = await run('click(menu(/nothing/)[0])')
  expect(report).toContain(
    '`click` is told nothing: what was looked for before it has come to none',
  )
})

test('a form is filled in though a field is written with other signs, and all it lacks is told at once', async () => {
  const at = windowOf([field('Full name', 'e1'), field('E-mail', 'e2'), field('City', 'e3')])
  const { run } = programsOver({ X: at.app })
  const { report } = await run("fill({ 'Full name': 'Ada', Email: 'ada@example.com' })")
  expect(at.values).toEqual(new Map(Object.entries({ e1: 'Ada', e2: 'ada@example.com' })))
  expect(report).toContain('“Email” is the textbox “E-mail”')
  const lacks = await run("fill({ Passport: '1', City: 'Patras', Visa: '2' })")
  expect(at.values.get('e3')).toBe('Patras')
  expect(lacks.report).toContain('no control is named "Passport"')
  expect(lacks.report).toContain('no control is named "Visa"')
})

test('a choice among radio buttons is a field by the words of their group', async () => {
  const at = windowOf([
    field('Delivery date', 'e1'),
    {
      r: 'group',
      n: 'Delivery',
      e: 'e2',
      k: [
        { r: 'radio', n: 'Standard, 3 to 5 days', e: 'e3', s: ['checked'] },
        { r: 'radio', n: 'Express, next day', e: 'e4' },
      ],
    },
  ])
  const { run, told } = programsOver({ X: at.app })
  await run("fill({ Delivery: 'Express', 'Delivery date': '2027-01-15' }, { asks: 'So?' })")
  expect(at.values).toEqual(new Map(Object.entries({ e4: 'true', e1: '2027-01-15' })))
  expect(told.about).toEqual(['“Delivery”: “Express”, “Delivery date”: “2027-01-15”'])
  await run("fill('Delivery', 'Standard'); select('Delivery', 'Express'); fill({ Express: true })")
  expect(at.acts.map(({ op, ref }) => `${op} ${ref}`).slice(2)).toEqual([
    'type e3',
    'type e4',
    'type e4',
  ])
  const { report } = await run("fill({ Delivery: 'Pigeon', 'Delivery date': '2027-02-01' })")
  expect(report).toContain(
    '“Delivery” has no “Pigeon”, only “Standard, 3 to 5 days”, “Express, next day”',
  )
  expect(at.values.get('e1')).toBe('2027-02-01')
})

test('each field of a form but the last of those that are there says that another follows, and is not waited for alone', async () => {
  const at = windowOf(
    [field('Full name', 'e1'), field('City', 'e2'), { r: 'checkbox', n: 'Gift', e: 'e3' }],
    () => (at.values.has('e3') ? [field('Words for the card', 'e4')] : []),
  )
  const { run } = programsOver({ X: at.app })
  await run("fill({ 'Full name': 'Ada', City: 'Patras', 'Words for the card': 'Hi', Gift: true })")
  expect(at.acts.map(({ ref, more }) => [ref, more === true])).toEqual([
    ['e1', true],
    ['e2', true],
    ['e3', false],
    ['e4', false],
  ])
  at.acts.length = 0
  await run("fill('City', 'Paphos')")
  expect(at.acts.map(({ more }) => more)).toEqual([undefined])
})

test('of a field and a box of one name the value tells which is meant', async () => {
  const at = windowOf([field('Company', 'e1'), { r: 'checkbox', n: 'Company', e: 'e2' }])
  const { run } = programsOver({ X: at.app })
  await run("fill({ Company: 'Navy' }); fill('Company', true)")
  expect(at.acts.map(({ ref, value }) => [ref, value])).toEqual([
    ['e1', 'Navy'],
    ['e2', 'true'],
  ])
})

test('a field that cannot be written keeps none of the others from it, and is told with what it was', async () => {
  const at = windowOf([field('First', 'e1'), field('Birthday', 'e2'), field('City', 'e3')])
  const { run } = programsOver({
    X: {
      ...at.app,
      does: (act) => {
        if (act.ref === 'e2') throw new Error('the app put back what was there')
        const told = at.app.does(act)
        if (act.ref === 'e3') throw new Error('form: the textbox "First" shows nothing')
        return told
      },
    },
  })
  const { report, missed } = await run("fill({ First: 'Ada', Birthday: 'soon', City: 'Patras' })")
  expect([missed, [...at.values.keys()]]).toEqual([true, ['e1', 'e3']])
  expect(report).toContain(
    '“Birthday”: the app put back what was there\nthe textbox "First" shows nothing',
  )
  // After a no nothing more is written.
  const no = windowOf([field('First', 'e1'), field('City', 'e3')])
  const asked = programsOver({
    X: {
      ...no.app,
      does: (act) => {
        no.app.does(act)
        throw new Error('the person said no')
      },
    },
  })
  await asked.run("fill({ First: 'Ada', City: 'Patras' }, { asks: 'So?' })")
  expect(no.acts.map(({ ref }) => ref)).toEqual(['e1'])
})

test('a field that the others bring is filled in after them', async () => {
  const at = windowOf([{ r: 'checkbox', n: 'Gift', e: 'e1' }], () =>
    at.values.has('e1') ? [field('Words for the card', 'e2')] : [],
  )
  const { run } = programsOver({ X: at.app })
  const { missed } = await run("fill({ 'Words for the card': 'Hi', Gift: true })")
  expect([missed, at.values.get('e2')]).toEqual([false, 'Hi'])
})

test('the question before a form is of every field in it', async () => {
  const at = windowOf([field('Full name', 'e1'), field('City', 'e3')])
  const { run, told } = programsOver({ X: at.app })
  await run("fill({ 'Full name': 'Ada', City: 'Patras' }, { asks: 'Fill it in?' })")
  expect([told.asked, told.about]).toEqual([
    ['Fill it in?', null],
    ['“Full name”: “Ada”, “City”: “Patras”'],
  ])
})

test('what was read of one app is not taken for another, nor for what a kept one has done since', async () => {
  const { app } = chatApp()
  const { run } = programsOver({ Chats: app, Empty: windowOf([]).app })
  expect((await run("print(has('Anna')); open('Empty'); print(has('Anna'))")).report).toBe(
    'true\nfalse',
  )
  const { run: again } = programsOver({ Chats: app })
  const program = `
    click('Anna Smith')
    const kept = open('Chats')
    print(one('Message').value === '')
    kept.fill('Message', 'hi')
    print(one('Message').value)
  `
  expect((await again(program)).report).toBe('true\nhi')
})

test('the words of one part are told alone, and a box is set by a pattern of its name', async () => {
  const at = windowOf([
    {
      r: 'list',
      n: 'Messages',
      e: 'e1',
      k: [
        { r: 'text', n: 'Hi' },
        { r: 'text', n: 'See you' },
      ],
    },
    { r: 'text', n: 'Something else' },
    { r: 'switch', n: 'Display the time with seconds', e: 'e2' },
  ])
  const { run } = programsOver({ X: at.app })
  const { report } = await run("print(text('Messages')); fill(/with seconds/, true)")
  expect(report).toStartWith('Messages Hi See you')
  expect(report).not.toContain('Something else')
  expect(at.values.get('e2')).toBe('true')
  expect((await run('fill(/with seconds/)')).missed).toBe(true)
})

test('a program that has looked may name what it saw by its ref', async () => {
  const { app, state } = chatApp()
  const { run } = programsOver({ Chats: app })
  expect((await run("print(look()); click('e11')")).missed).toBe(false)
  expect((await run("print(look('Chats')); click('e10')")).missed).toBe(false)
  expect(state.acts).toEqual(['click e11', 'click e10'])
})

test('what is put into an app last is not told back as the answer', async () => {
  const { run } = programsOver({}, { commands: notesApp().port })
  const { report } = await run("const n = Application('Notes').notes[0]; n.body = n.body() + '!'")
  expect(report).toBe('Done: 1.')
  expect((await run('let x = 0; x = 5')).report).toBe('5')
})
