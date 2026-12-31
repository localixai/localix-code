/** What any program would write that knows how apps are scripted, and has not read what is ours: it is done as it is meant. */
import { describe, expect, test } from 'bun:test'

import { programsOver } from '../support/chat-app.ts'
import { notesApp } from '../support/notes-app.ts'

const over = (options?: Parameters<typeof notesApp>[0]) => {
  const app = notesApp(options)
  const { run } = programsOver({}, { commands: app.port, asks: async () => true })
  return { ...app, run }
}

describe('what any program would write', () => {
  test('picks by the words it has for it, and by a pattern that is no more than words', async () => {
    const { run } = over()
    const program = `
      const { notes } = Application('Notes')
      print(notes.whose({ name: { contains: 'Gro' } }).name())
      print(notes.whose({ name: /Tri/i }).name())
      print(notes.whose({ name: /^Plan$/ }).name())
      print(notes.count(), notes.whose({ isPinned: false }).count())
    `
    expect((await run(program)).report).toBe('Groceries\nTrip\nPlan\n3 2')
    expect((await run("Application('Notes').notes.whose({ name: /tr.p/ })()")).report).toContain(
      'an app picks by words, not by /tr.p/: .filter((one) => /tr.p/.test(one.name()))',
    )
    expect(
      (await run("Application('Notes').notes.whose({ name: { like: 'a' } })()")).report,
    ).toContain('there is no `like` to pick by: equals, contains')
  })

  test('something new is what it has become, once it is somewhere', async () => {
    const { run, notes } = over()
    const program = `
      const app = Application('Notes')
      const note = app.Note({ name: 'Packing', body: 'socks' })
      app.folders.byName('Home').notes.push(note)
      note.body = note.body() + ', hat'
      print(note.name(), note.body(), note.exists())
      note.delete({ asks: 'Delete it again?' })
      print(app.notes.length)
    `
    expect((await run(program)).report).toBe('Packing socks, hat true\n3')
    expect(notes()).toHaveLength(3)
    expect(
      (await run("const n = Application('Notes').Note({ body: 'x' }); n.body()")).report,
    ).toContain('a new note is nowhere yet, and has no `body`')
  })
})

test('what is chosen in an app is a list, called or not, though there is one of it, or none', async () => {
  const program = `
    const app = Application('Notes')
    print(app.selection.length, app.selection().length)
    print(app.selection.map((note) => note.name()))
    if (app.selection.length > 0) print(app.selection[0].name(), app.selection().at(0).name())
    for (const note of app.selection) print(note.body())
  `
  const said = async (chosen: readonly string[]) => (await over({ chosen }).run(program)).report
  expect(await said(['Trip', 'Plan'])).toBe('2 2\nPlan\nTrip\nPlan Plan\none\nhotel')
  expect(await said([])).toBe('0 0\n[]')
})

test('of several a list’s own way is meant, though the app has a command called so', async () => {
  const { run, told } = over()
  const program =
    "Application('Notes').notes.sort((a, b) => (a.name() < b.name() ? -1 : 1)).map((one) => one.name())"
  expect((await run(program)).report).toBe('Groceries\nPlan\nTrip')
  expect(told.some(({ command }) => command === 'DATASORT')).toBe(false)
})

test('an app that tells its words only as it runs is asked for them with the system’s question to the person', async () => {
  const program = "Application('Notes').notes.length"
  const yes = over({ tells: 'yes' })
  expect((await yes.run(program)).report).toBe('3')
  expect((await yes.run(program)).report).toBe('3')
  expect(yes.counts.terms).toBe(2)
  const no = over({ tells: 'no' })
  expect((await no.run(program)).report).toContain(
    "the person has not let Localix Code give Notes commands (System Settings, Privacy & Security, Automation): work in its window, open('Notes')",
  )
})
