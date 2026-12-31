/** What any program would write that knows how apps are scripted, and has not read what is ours: it is done as it is meant. */
import { describe, expect, test } from 'bun:test'

import type { Commands } from '../../src/index.ts'
import { isSpec } from '../../src/commands/wire.ts'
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
    'the person has said no to Localix Code giving Notes commands: do nothing more in Notes, and ask them whether to go on in its window',
  )
})

test('what several are told by is a list, though there is one of them, or none', async () => {
  const { run } = over()
  const program = `
    const { notes } = Application('Notes')
    print(notes.whose({ name: 'Nobody' }).name(), notes.whose({ name: 'Nobody' }).name().length)
    print(notes.whose({ name: 'Trip' }).body().map((words) => words.toUpperCase()))
    print(notes.whose({ name: 'Trip' }).pick('name', 'body')[0].body)
  `
  expect((await run(program)).report).toBe('[] 0\nHOTEL\nhotel')
})

test('a list of things is thrown away by one yes, which names each of them', async () => {
  const app = notesApp()
  const questions: string[] = []
  const { run } = programsOver(
    {},
    { commands: app.port, asks: async (question) => questions.push(question) > 0 },
  )
  const program = `
    const app = Application('Notes')
    const old = app.notes().filter((note) => note.name() !== 'Plan')
    app.delete(old, { asks: 'Delete the old ones?' })
    print(app.notes.name())
  `
  expect((await run(program)).report).toBe('Plan')
  expect(questions).toEqual(['Delete the old ones?\ndelete 2 notes: “Groceries”, “Trip” in Notes'])
})

const text = (name: string, code: string) => ({ name, code, type: ['text'] })

/** A letter in Mail, as its question to the person needs it: who it goes to, and who sees it beside. */
const letter = (all: Readonly<Record<string, readonly string[]>>) => {
  const recipients = Object.keys(all).map((name) => ({
    name,
    code: name.slice(0, 4),
    fields: [text('address', 'radd')],
    holds: [],
  }))
  const kinds = [
    { name: 'application', code: 'capp', fields: [], holds: ['outgoing message'] },
    {
      name: 'outgoing message',
      code: 'bcke',
      fields: [text('subject', 'subj')],
      holds: Object.keys(all),
    },
    ...recipients,
  ]
  const commands = [
    { name: 'send', code: 'emsgsend', direct: { type: ['outgoing message'] }, fields: [] },
  ]
  const port: Commands = {
    runs: async () => true,
    terms: async () => ({
      id: 'com.test.mail',
      name: 'Mail',
      terms: { kinds, commands, choices: [] },
    }),
    tell: async ({ command, direct }) => {
      if (command !== 'coregetd' || !isSpec(direct)) return null
      const { from, key } = direct
      if (isSpec(from) && direct.form === 'prop' && (key as { type: string }).type === 'radd')
        return [
          ...(Object.entries(all).find(([name]) => name.slice(0, 4) === from.want)?.[1] ?? []),
        ]
      return direct.form === 'prop' ? 'Hi' : direct
    },
  }
  return port
}

test('a letter is asked about with all who will see it', async () => {
  const questions: string[] = []
  const { run } = programsOver(
    {},
    {
      commands: letter({
        'to recipient': ['anna@example.test'],
        'cc recipient': [],
        'bcc recipient': ['audit@example.test', 'b@example.test'],
      }),
      asks: async (question) => questions.push(question) > 0,
    },
  )
  await run("Application('Mail').outgoingMessages[0].send({ asks: 'Send the reply to Anna?' })")
  expect(questions).toEqual([
    'Send the reply to Anna?\nsend the outgoing message “Hi” to anna@example.test, bcc audit@example.test, b@example.test in Mail',
  ])
})

test('it tells its words to a program that does not know them', async () => {
  const { run } = over()
  const { report } = await run(
    "const app = Application('Notes'); print(app.help()); print(app.help('note')); print(app.help('export'))",
  )
  expect(report).toContain('kinds: application, folder, note')
  expect(report).toContain(
    'commands: send(note, { to }), doScript(text), sort(note), export(note, { in, as })',
  )
  expect(report).toContain('colour: plain | light yellow')
  expect(report).toContain('export({ in: file, as: PDF })')
})

test('whether an app runs is asked without having it begin, and what every script sets first changes nothing', async () => {
  const { run, told } = over()
  const program = `
    const app = Application('Notes')
    app.includeStandardAdditions = true
    if (app.running()) print(app.notes.length); else print('it does not run')
  `
  expect((await run(program)).report).toBe('it does not run')
  expect(told).toHaveLength(0)
  expect((await run('app.notes.length; app.running()')).report).toBe('true')
})

test('a field that the app does not know is an error, and not left out', async () => {
  const { run, notes } = over()
  const { report } = await run(
    "const app = Application('Notes'); app.notes.push(app.Note({ name: 'Draft', bdy: 'text' }))",
  )
  expect(report).toContain('a note has no `bdy`: `body` is meant')
  expect(notes()).toHaveLength(3)
})

test('a part of a list past its end is empty, whatever is asked of it', async () => {
  const { run } = over()
  const program = `
    const none = Application('Notes').notes.slice(3, 5)
    print(none.pick('name', 'body').length, none.length, none.name().length, none().length)
    for (const one of none) print(one.name())
  `
  expect((await run(program)).report).toBe('0 0 0 0')
  expect(
    (await run("Application('Notes').notes.slice(3).delete({ asks: 'So?' })")).report,
  ).toContain('nothing was done')
})

test('several fields of each are of the same moment, or none are told', async () => {
  const app = notesApp()
  let reads = 0
  const port: Commands = {
    ...app.port,
    tell: async (command) => {
      const { direct } = command
      const came = await app.port.tell(command)
      // A new one stands first from the second read on.
      return isSpec(direct) && direct.form === 'prop' && (reads += 1) > 1 && Array.isArray(came)
        ? [came.at(-1) ?? null, ...came.slice(0, -1)]
        : came
    },
  }
  const { run } = programsOver({}, { commands: port })
  expect((await run("Application('Notes').notes.pick('name', 'body')")).report).toContain(
    'has changed while it was read',
  )
  expect(
    (await over().run("print(Application('Notes').notes.pick('name', 'body')[1].body)")).report,
  ).toBe('milk')
})
