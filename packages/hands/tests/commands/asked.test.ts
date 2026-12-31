/**
 * What the person is asked before a command that cannot be taken back, and what their yes is of: that very thing, those very people, and one command. What has changed while they
 * thought is not done, and what a program keeps for the next one has no yes of its own.
 */
import { expect, test } from 'bun:test'

import { chatApp, programsOver } from '../support/chat-app.ts'
import { notesApp } from '../support/notes-app.ts'
import { postApp } from '../support/post-app.ts'
import type { Letter } from '../support/post-app.ts'

const HI: Letter = { id: 'l1', subj: 'Hi', trcp: ['anna@example.test'], brcp: ['b@example.test'] }

/** Programs over that app. `meanwhile`: what happens while the person thinks. */
function posts(app: ReturnType<typeof postApp>, meanwhile: () => void = () => undefined) {
  const questions: string[] = []
  const asks = async (question: string) => {
    questions.push(question)
    meanwhile()
    return true
  }
  const { run } = programsOver({}, { commands: app.port, asks })
  return {
    questions,
    run: async (program: string) => run(`const P = Application('Post'); ${program}`),
  }
}

test('what goes to a chat goes to the one that was named, wherever it stands by then', async () => {
  const app = postApp(
    [],
    [
      { id: 'c1', name: 'Anna' },
      { id: 'c2', name: 'Boris' },
    ],
  )
  const { run, questions } = posts(app, () => {
    app.state.chats = app.state.chats.toReversed()
  })
  await run("P.send('On my way', { to: P.chats[0], asks: 'Tell her?' })")
  expect(questions).toEqual(['Tell her?\nsend “On my way” to the chat “Anna” in Post'])
  expect(app.sent).toEqual([
    {
      command: 'postsend',
      direct: 'On my way',
      fields: { 'TO  ': { want: 'icht', form: 'ID  ', key: 'c1', from: null } },
    },
  ])
})

test('a chat with no name is told by its number', async () => {
  const app = postApp([], [{ id: 'any;-;+35799000000', name: null }])
  const { run, questions } = posts(app)
  await run("P.send('Hi', { to: P.chats[0], asks: 'Send it?' })")
  expect(questions).toEqual(['Send it?\nsend “Hi” to the chat “any;-;+35799000000” in Post'])
})

test('a letter that is written over while they think is not sent', async () => {
  const app = postApp([HI])
  const { run } = posts(app, () => {
    app.state.letters[0] = { ...HI, trcp: ['anna@example.test', 'press@example.test'] }
  })
  const { report } = await run("P.outgoingMessages[0].send({ asks: 'Send it?' })")
  expect(report).toContain(
    'what the person was asked about has changed meanwhile: nothing was done',
  )
  expect(app.sent).toEqual([])
})

test('of several letters each is asked about with everybody it goes to', async () => {
  const many = Array.from({ length: 10 }, (_, at) => `m${at}@example.test`)
  const app = postApp([HI, { id: 'l2', subj: 'All', trcp: many }])
  const { run, questions } = posts(app)
  await run("P.outgoingMessages.send({ asks: 'Send both?' })")
  expect(questions).toEqual([
    `Send both?\nsend 2 outgoing messages: “Hi” to anna@example.test, bcc b@example.test, “All” to ${many.join(', ')} in Post`,
  ])
  expect(app.sent.map(({ direct }) => direct)).toMatchObject([{ key: 'l1' }, { key: 'l2' }])
})

test('a letter that does not tell whom it goes to is not asked about, nor sent', async () => {
  const app = postApp([HI])
  app.state.isShut = true
  const { run, questions } = posts(app)
  const { missed } = await run("P.outgoingMessages[0].send({ asks: 'Send it?' })")
  expect([missed, questions, app.sent]).toEqual([true, [], []])
})

test('what is thrown away by being set so waits for a yes, and a password is nobody’s to set', async () => {
  const app = postApp([HI])
  const { run, questions } = posts(app)
  expect((await run('P.messages[0].deletedStatus = true')).report).toContain(
    "`deletedStatus` set so does away with it, and waits for the person's yes: deletedStatus.set(true, { asks:",
  )
  expect((await run("P.setPassword('x', { asks: 'Lock it?' })")).report).toContain(
    '`set password` is the person’s to choose'.replace('’', "'"),
  )
  expect([questions, app.sent]).toEqual([[], []])
  await run("P.messages[0].deletedStatus.set(true, { asks: 'Throw it away?' })")
  expect(questions).toEqual(['Throw it away?\nset the deleted status of the message “Hi” in Post'])
  await run('P.messages[0].deletedStatus = false')
  expect(app.sent).toHaveLength(2)
})

/** Programs over the notes. */
function notes(yes: boolean | ((at: number) => boolean) = true) {
  const app = notesApp()
  const questions: string[] = []
  const asks = async (question: string) => {
    questions.push(question)
    return typeof yes === 'boolean' ? yes : yes(questions.length)
  }
  return { ...app, questions, run: programsOver({}, { commands: app.port, asks }).run }
}

test('the agent’s words keep their lines, and none of them is taken for what is really done', async () => {
  const { run, questions } = notes()
  await run("ask('Delete these?\\n- Plan\\n\\n-  Trip ')")
  await run("Application('Notes').notes[0].delete({ asks: 'Delete it?\\r\\nFor good.' })")
  expect(questions).toEqual([
    'Delete these?\u2028- Plan\u2028- Trip',
    'Delete it?\u2028For good.\ndelete the note “Plan” in Notes',
  ])
})

test('a yes to a question of the program’s own is of one command, which is asked about in the app’s words', async () => {
  const one = notes()
  await one.run("if (ask('Delete the trip?')) Application('Notes').notes.byName('Trip').delete()")
  expect(one.questions).toEqual([
    'Delete the trip?',
    'Delete the trip?\ndelete the note “Trip” in Notes',
  ])
  expect(one.notes().map(({ pnam }) => pnam)).toEqual(['Plan', 'Groceries'])
  // More than one is told of all at once.
  const all = notes()
  const { report } = await all.run(
    "if (ask('Delete both?')) for (const one of Application('Notes').notes()) one.delete()",
  )
  expect(report).toContain(
    "of many, of all at once: Application('Notes').delete(list, { asks: '…' })",
  )
  expect(all.notes()).toHaveLength(2)
  // A no to a later question is a no, whatever they said before.
  const no = notes((at) => at === 1)
  await no.run("ask('May I?'); ask('Delete it?'); Application('Notes').notes[0].delete()")
  expect(no.notes()).toHaveLength(3)
})

test('what a program keeps for the next one is done by that one’s leave', async () => {
  const app = notes()
  await app.run(
    "const { delete: away } = Application('Notes').notes.byName('Trip'); ask('Shall I?')",
  )
  const { missed, report } = await app.run('away()')
  expect([missed, app.notes().length]).toEqual([true, 3])
  expect(report).toContain("waits for the person's yes")
})

test('of many what was done is told where one of them fails, and each is done once', async () => {
  const app = notes()
  const twice =
    "const [plan] = Application('Notes').notes(); Application('Notes').delete([plan, plan], { asks: 'Delete?' })"
  expect((await app.run(twice)).missed).toBe(false)
  expect(app.notes()).toHaveLength(2)
  const post = postApp([HI, { id: 'l2', subj: 'Two' }, { id: 'l3', subj: 'Three' }])
  const { run } = posts({
    ...post,
    port: {
      ...post.port,
      tell: async (command) => {
        if (command.command === 'postsend' && post.sent.length === 1)
          throw new Error('error -10000: Full.')
        return post.port.tell(command)
      },
    },
  })
  const { report } = await run("P.outgoingMessages.send({ asks: 'Send all?' })")
  expect(report).toContain('1 of 3 were done, and the next was not: Post could not do that')
  expect(report).toEndWith('1 done before it.')
})

test('an app the person has said no to is left by every way there is, until they have written again', async () => {
  let turn = 1
  const { app, state } = chatApp()
  const kept = notesApp({ tells: 'no' })
  const { run } = programsOver(
    { Chats: app, Notes: app },
    { commands: kept.port, turn: () => turn },
  )
  await run("open('Notes')")
  const { report, state: window } = await run("Application('Notes').notes.name()")
  expect(report).toContain('the person has said no to Localix Code giving Notes commands')
  expect(window).toBeNull()
  for (const line of [
    "try { Application('Notes').name() } catch {} click('Anna Smith')",
    "open('notes'); print(text())",
    'print(outline())',
    'look()',
  ]) {
    const { missed, state: seen, report: said } = await run(line)
    expect([line, missed, seen, said.includes('Anna')]).toEqual([
      line,
      true,
      null,
      line.includes('Anna'),
    ])
  }
  expect(state.acts).toEqual([])
  // Another app is worked in as before, and a word of theirs is a new say.
  expect((await run("open('Chats'); click('Anna Smith')")).missed).toBe(false)
  turn = 2
  expect((await run("open('Notes'); click('Boris')")).missed).toBe(false)
})
