/** An app's own commands as a program gives them: what it is told, what the program has of the answer, and what is not told at all. */
import { describe, expect, test } from 'bun:test'

import { programsOver } from '../support/chat-app.ts'
import { notesApp } from '../support/notes-app.ts'

const over = (options?: Parameters<typeof notesApp>[0], yes = true) => {
  const app = notesApp(options)
  const questions: string[] = []
  const { run } = programsOver(
    {},
    {
      commands: app.port,
      asks: async (question) => {
        questions.push(question)
        return yes
      },
    },
  )
  return { ...app, run, questions }
}

describe('what an app holds', () => {
  test('all of a kind answer at once, in one trip', async () => {
    const { run, told } = over()
    expect((await run("Application('Notes').notes.name()")).report).toBe('Plan\nGroceries\nTrip')
    expect(told).toHaveLength(1)
  })

  test('one is told by its place, its name or its id, and by what it is of', async () => {
    const { run } = over()
    const program = `
      const app = Application('Notes')
      print(app.notes[0].name(), app.notes.at(-1).name(), app.notes.last.name())
      print(app.folders.byName('Home').notes[0].body())
      print(app.folders['Home'].notes.length, app.notes.byId('x-2').name())
      print(app.notes.byName('Nobody').exists(), app.notes.byName('Trip').exists())
    `
    expect((await run(program)).report).toBe('Plan Trip Trip\nmilk\n2 Plan\nfalse true')
  })

  test('it picks by a test itself, by several, and by what is not so', async () => {
    const { run, told } = over()
    const program = `
      const { notes } = Application('Notes')
      print(notes.whose({ isPinned: false }).name())
      print(notes.whose({ name: { _contains: 'r' }, isPinned: false }).name().length)
      print(notes.whose({ _or: [{ name: 'Plan' }, { body: 'hotel' }] }).name())
      print(notes.whose({ colour: 'light yellow' })[0].name(), notes.whose({ name: { _not: 'Plan' } }).length)
      print(notes.whose({ name: 'Nobody' })())
    `
    expect((await run(program)).report).toBe('Groceries\nTrip\n2\nPlan\nTrip\nGroceries 2\n[]')
    expect(told.every(({ command }) => command === 'coregetd')).toBe(true)
  })

  test('a part of a long list is asked for alone, and no further than it goes', async () => {
    const { run, told } = over()
    const program =
      "const { notes } = Application('Notes'); print(notes.slice(1, 20).name()); print(notes.slice(5))"
    expect((await run(program)).report).toBe('Groceries\nTrip\n[]')
    expect(told.filter(({ command }) => command === 'coregetd')).toHaveLength(1)
  })

  test('several fields of each come as things, a trip a field', async () => {
    const { run, told } = over()
    const program = "Application('Notes').notes.pick('name', 'isPinned', 'colour', 'creationDate')"
    const { report } = await run(program)
    expect(JSON.parse(report.split('\n')[1] ?? '')).toEqual({
      name: 'Groceries',
      isPinned: false,
      colour: 'light yellow',
      creationDate: '1970-01-01T00:33:20+00:00',
    })
    expect(told).toHaveLength(4)
  })

  test('a list of its things is gone through as any list', async () => {
    const { run } = over()
    const program = `
      const { notes } = Application('Notes')
      for (const note of notes) if (note.isPinned()) print(note.name())
      print(notes.filter((note) => note.body().length > 4).map((note) => note.name()).join())
      const [first, ...rest] = notes()
      print(first.name(), rest.length)
    `
    expect((await run(program)).report).toBe('Plan\nTrip\nPlan 2')
  })

  test('what an app tells only of a thing it has told of is asked in two breaths', async () => {
    const { run } = over()
    expect((await run("Application('Notes').notes[1].container.name()")).report).toBe('Home')
  })
})

test('a field that nobody has called is asked for where something is done with it', async () => {
  const { run } = over()
  const program = `
    const app = Application('Notes')
    for (const note of app.notes) if (note.isPinned) print(note.name + '!')
    print(app.notes[1].name.toLowerCase(), app.notes.whose({ name: app.notes[2].name }).length)
    app.notes[0].body = app.notes[1].body
    print(app.notes[0].body)
  `
  expect((await run(program)).report).toBe('Plan!\ngroceries 1\nmilk')
})

describe('what is changed', () => {
  test('a field is set by an assignment, of one or of many', async () => {
    const { run, notes } = over()
    const { report, missed } = await run(`
      const { notes } = Application('Notes')
      const note = notes.byName('Groceries')
      note.body = note.body() + ', bread'
      note.colour = 'plain'
      notes.isPinned = true
      note.body()
    `)
    expect([report, missed]).toEqual(['milk, bread', false])
    expect(notes()[1]).toMatchObject({ body: 'milk, bread', colr: { choice: 'cpla' } })
    expect(notes().every(({ pinn }) => pinn === true)).toBe(true)
  })

  test('something new is made where it is to stand, with what it is told by', async () => {
    const { run, notes, told } = over()
    const program = `
      const app = Application('Notes')
      app.folders.byName('Work').notes.push(app.Note({ name: 'Call', body: 'Anna' }))
      const made = app.make({ new: 'note', at: app.folders.byName('Home'), withProperties: { name: 'Gift' } })
      print(made.name(), app.folders.byName('Work').notes.name().join())
    `
    expect((await run(program)).report).toBe('Gift Plan,Call')
    expect(notes()).toHaveLength(5)
    expect(told[0]?.fields).toMatchObject({
      kocl: { type: 'note' },
      prdt: { record: { pnam: 'Call', body: 'Anna' } },
    })
  })

  test('a command waits for the yes the program asks for, and is not given after a no', async () => {
    const yes = over()
    await yes.run(
      "Application('Notes').notes.byName('Trip').delete({ asks: 'Delete the note Trip?' })",
    )
    expect(yes.questions).toEqual(['Delete the note Trip?\ndelete the note “Trip” in Notes'])
    expect(yes.notes()).toHaveLength(2)
    const no = over({}, false)
    const { report, missed } = await no.run(
      "const app = Application('Notes'); app.send(app.notes[0], { to: 'Anna', asks: 'Send it to Anna?' })",
    )
    expect(missed).toBe(true)
    expect(report).toContain('the person said no')
    expect(no.told.every(({ command }) => command === 'coregetd')).toBe(true)
  })

  test('what goes with a command goes by its own words: a file, one of several, a text', async () => {
    const { run, told } = over()
    await run("Application('Notes').notes[0].export({ in: Path('~/a.pdf'), as: 'PDF' })")
    expect(told[0]?.fields).toEqual({ kfil: { file: '~/a.pdf' }, fltp: { choice: 'pdff' } })
  })
})

/** What a program that comes to nothing is told, but for the line it is of. */
const why = async (program: string) => (await over().run(program)).report.split('\n')[1]

describe('the person’s yes', () => {
  test('is of the very thing that is named to them, wherever that stands by then', async () => {
    const app = notesApp()
    const questions: string[] = []
    const { run } = programsOver(
      {},
      {
        commands: app.port,
        asks: async (question) => {
          questions.push(question)
          // The list moves while they think.
          const plan = { want: 'note', form: 'name', key: 'Plan' }
          await app.port.tell({ app: 'x', command: 'coredelo', direct: plan })
          return true
        },
      },
    )
    await run("Application('Notes').notes[1].delete({ asks: 'Delete it?' })")
    expect(questions).toEqual(['Delete it?\ndelete the note “Groceries” in Notes'])
    expect(app.notes().map(({ pnam }) => pnam)).toEqual(['Trip'])
  })

  test('is asked wherever the program says so, and what is not read is an error', async () => {
    for (const [line, asked] of [
      [
        "notes[0].name.set('x', { asks: 'Rename it?' })",
        'Rename it?\nset the name of the note “Plan” in Notes',
      ],
      ["notes.push(app.Note({ name: 'New' }), { asks: 'Make it?' })", 'Make it?\nmake'],
      ["app.Note({ name: 'New' }).make({ asks: 'Make it?' })", 'Make it?\nmake'],
      [
        "app.send(notes[0], { to: 'Anna', asks: 'Send it?' })",
        'Send it?\nsend the note “Plan” to “Anna” in Notes',
      ],
      [
        "notes.whose({ isPinned: false }).delete({ asks: 'Delete them?' })",
        'Delete them?\ndelete 2 of “notes” in Notes',
      ],
    ] as const) {
      const at = over({}, false)
      const { report } = await at.run(
        `const app = Application('Notes'); const { notes } = app; ${line}`,
      )
      expect([line, at.questions[0]?.startsWith(asked)]).toEqual([line, true])
      expect(report).toContain('the person said no')
      expect(at.told.every(({ command }) => command === 'coregetd')).toBe(true)
    }
    for (const line of [
      "notes[0].send(undefined, { asks: 'Send?' })",
      "notes[0].name.set('x', {}, { asks: 'So?' })",
      'notes.push(app.Note({}), 1)',
    ]) {
      const at = over()
      const { missed } = await at.run(
        `const app = Application('Notes'); const { notes } = app; ${line}`,
      )
      expect([line, missed, at.told.length]).toEqual([line, true, 0])
    }
  })

  test('is needed for what cannot be taken back, though the program asks for none', async () => {
    const at = over()
    const { report } = await at.run("Application('Notes').notes[0].delete()")
    expect(report).toContain("`delete` waits for the person's yes: delete({ asks:")
    expect(at.notes()).toHaveLength(3)
  })

  test('to a question of the program’s own is of all that follows in it, and of no other program', async () => {
    const at = over()
    const program =
      "if (ask('Delete both?')) for (const note of Application('Notes').notes.whose({ isPinned: false })()) note.delete()"
    expect((await at.run(program)).missed).toBe(false)
    expect(at.notes()).toHaveLength(1)
    expect((await at.run("Application('Notes').notes[0].delete()")).missed).toBe(true)
    const no = over({}, false)
    await no.run(program)
    expect(no.notes()).toHaveLength(3)
  })
})

test('a callback may answer with a field it has not called', async () => {
  const { run } = over()
  const program = `
    const { notes } = Application('Notes')
    print(notes().filter((note) => note.isPinned).length, notes().every((note) => note.isPinned))
    print(notes().map((note) => note.name).join())
    print(Object.keys(Object.groupBy(notes(), (note) => note.colour)).join())
    print(notes().toSorted((a, b) => (a.name > b.name ? 1 : -1))[0].name)
  `
  expect((await run(program)).report).toBe(
    '1 false\nPlan,Groceries,Trip\nplain,light yellow\nGroceries',
  )
})

test('words that begin as a path does are words, but where only a file is taken', async () => {
  const { run, told } = over()
  await run(
    "const app = Application('Notes'); app.notes[0].body = '/start is the command'; app.notes[0].export({ in: '~/a.pdf' })",
  )
  expect(told[0]?.fields).toEqual({ data: '/start is the command' })
  expect(told[1]?.fields).toEqual({ kfil: { file: '~/a.pdf' } })
})

describe('what is said where it goes wrong', () => {
  test('a word it does not have, with the one that is meant', async () => {
    expect(await why("Application('Notes').notes[0].nmae()")).toBe(
      'a note has no `nmae`: `name` is meant',
    )
    expect(await why("Application('Notes').notes[0].folder()")).toBe(
      'a note has no `folder`: `container` is its folder',
    )
    expect(await why("Application('Notes').notes[0].price()")).toStartWith(
      'a note has no `price`; it has: name, body, isPinned',
    )
    expect(await why("Application('Notes').notes[0].colour = 'red'")).toBe(
      '“red” is none to choose from: plain, light yellow',
    )
    expect(await why("Application('Notes').notes[0].send({ whom: 'Anna', asks: 'Send?' })")).toBe(
      '`send` takes to, not `whom`',
    )
  })

  test('a thing that is not there, and an app that is not', async () => {
    expect(await why("Application('Notes').notes.byName('Nobody').body()")).toStartWith(
      'there is no Application(\'Notes\').notes.byName("Nobody").body',
    )
    expect(await why("Application('Nots')")).toBe('there is no app called "Nots" on this Mac')
  })

  test('what runs what it is told is told nothing', async () => {
    expect(await why("Application('Notes').doScript('rm -rf ~')")).toStartWith(
      '`do script` runs what it is told, which is not done from here',
    )
  })
})

test('the system may ask the person before the first command, and is not let to again', async () => {
  const { run, counts } = over({ asks: true })
  expect(
    (await run("const { notes } = Application('Notes'); notes.length + notes().length")).report,
  ).toBe('6')
  expect(counts.asks).toBe(1)
})

test('the words of an app are read once for all the programs of a chat', async () => {
  const { run, counts } = over()
  await run("const notes = Application('Notes').notes")
  await run("Application('notes').folders.name()")
  expect((await run('notes.length')).report).toBe('3')
  expect(counts.terms).toBe(1)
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
