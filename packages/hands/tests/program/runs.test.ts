/**
 * One program at a time: what is done, printed and asked is of the program that began it, however late it comes back; one that was ended does nothing more, whatever has begun since; and what
 * one has named the next goes on with as its own.
 */
import { expect, test } from 'bun:test'

import { chatApp, programsOver } from '../support/chat-app.ts'
import { notesApp } from '../support/notes-app.ts'

/** Fifty times as fast as the clock on the wall. */
const FAST = 50
const clock = {
  now: () => performance.now() * FAST,
  date: Date.now,
  rest: (ms: number) => new Promise((done) => void setTimeout(done, ms / FAST)),
}

const quiet = (): void => undefined
/** Whoever would answer the person's question, before it is put. */
const nobody: (yes: boolean) => void = () => undefined

/** Ten times faster still, for what waits longer than a call does. */
const fast = {
  now: () => performance.now() * 500,
  date: Date.now,
  rest: (ms: number) => new Promise((done) => void setTimeout(done, ms / 500)),
}

test('one that was ended and comes back late does nothing in the next', async () => {
  const { app, state } = chatApp()
  const { run, programs } = programsOver({ Chats: app }, { clock })
  // It sleeps past the time that is given it to end in.
  const first = run("sleep(9); print('from the ' + 'first'); click('Anna')")
  await clock.rest(200)
  await programs.call({ stop: true })
  const second = await run("sleep(8); print('from the second')")
  expect(second.report).toContain('from the second')
  expect(second.report).not.toContain('from the first')
  await clock.rest(3000)
  expect(state.acts).toEqual([])
  expect((await first).report).not.toContain('from the first')
})

test('one that was ended and comes back late leaves the next one its names as they are', async () => {
  const { app } = chatApp()
  const { run } = programsOver({ Chats: app }, { clock: fast })
  await run("let who = 'nobody'")
  // Its call is answered while it goes on; the next program ends it, and is itself over before the sleep is.
  const first = await run(
    "var where = 'first'; who = 'Anna'; let when = 'then'; " + 'sleep(28); '.repeat(4),
  )
  expect(first.report).toStartWith('The program still runs')
  await run("var where = 'second'; let when = 'now'; who = 'Boris'")
  await fast.rest(40_000)
  expect((await run('print(who, where, when)')).report).toEndWith('Boris second now')
})

test('one that was ended while it looked for a thing does not press it as it comes', async () => {
  const { app, state } = chatApp()
  const shown = { late: false }
  const { run, programs } = programsOver(
    {
      Chats: {
        ...app,
        tree: () => [...app.tree(), ...(shown.late ? [{ r: 'button', n: 'Late', e: 'e77' }] : [])],
      },
    },
    { clock },
  )
  const first = run("click('Late')")
  await clock.rest(500)
  const ended = programs.call({ stop: true })
  shown.late = true
  await ended
  await first
  await clock.rest(3000)
  expect(state.acts).toEqual([])
})

test('one that was ended goes not one step on, though what it waited for has come', async () => {
  const { app } = chatApp()
  const { run } = programsOver({ Chats: app }, { clock: fast })
  await run("let who = 'nobody'")
  await run("wait(28); wait(28); wait(28); wait(28); who = 'the first'")
  await run('0')
  await fast.rest(40_000)
  expect((await run('who')).report).toEndWith('nobody')
})

test('however long the person thinks, the program has its time left; and once it was stopped their yes is of nothing', async () => {
  const { app } = chatApp()
  const notes = notesApp()
  let answers = nobody
  const asks = () => new Promise<boolean>((done) => void (answers = done))
  const { run, programs } = programsOver(
    { Chats: app },
    { clock: fast, commands: notes.port, asks },
  )
  const slow = "Application('Notes').notes[0].delete({ asks: 'Delete it?' }); print('gone')"
  expect((await run(slow)).report).toContain('The program still runs')
  // More than all the time a program has.
  await fast.rest(16 * 60_000)
  answers(true)
  expect((await programs.call({})).report).toContain('gone')
  expect(notes.notes()).toHaveLength(2)
  expect((await run(slow)).report).toContain('The program still runs')
  const stopped = programs.call({ stop: true })
  await fast.rest(100)
  answers(true)
  await stopped
  await fast.rest(1000)
  expect(notes.notes()).toHaveLength(2)
})

test('a command that waited for the system’s own question is not given once its program was stopped', async () => {
  let says = quiet
  const notes = notesApp({ asks: true, asked: () => new Promise((done) => void (says = done)) })
  const { run, programs } = programsOver({}, { clock: fast, commands: notes.port })
  const slow = run("Application('Notes').notes[0].body = 'gone'")
  await fast.rest(500)
  const stopped = programs.call({ stop: true })
  await fast.rest(500)
  says()
  await stopped
  await slow
  await fast.rest(1000)
  expect([notes.counts.asks, notes.told]).toEqual([1, []])
  expect((await run("Application('Notes').notes[0].body()")).report).toContain('one')
})

test('nothing of what a call came to is held once it is answered', async () => {
  const { app } = chatApp()
  const held: WeakRef<object>[] = []
  const shoot = async () => {
    const picture = { data: 'x'.repeat(1000), mimeType: 'image/jpeg' }
    held.push(new WeakRef(picture))
    return { picture, width: 1, height: 1 }
  }
  const { run } = programsOver({ Chats: app }, { shoot, clock: fast })
  for (let at = 0; at < 20; at += 1) await run('shot()')
  await fast.rest(100_000)
  Bun.gc(true)
  await fast.rest(1000)
  Bun.gc(true)
  expect(held.filter((one) => one.deref() !== undefined).length).toBeLessThan(5)
})

test('what one has named the next goes on with, and is told of it', async () => {
  const { app, state } = chatApp()
  const notes = notesApp()
  const questions: string[] = []
  const { run } = programsOver(
    { Chats: app },
    { commands: notes.port, asks: async (question) => questions.push(question) > 0 },
  )
  await run(
    "const chats = open('Chats'); const rows = all('row'); const notes = Application('Notes'); const trip = notes.notes.byName('Trip')",
  )
  const { report, missed } = await run(
    "rows[1].click(); print(chats.one('heading').name, trip.body()); trip.delete({ asks: 'Delete it?' }); notes.notes.length",
  )
  expect([missed, report]).toEqual([false, 'Boris hotel\n2'])
  expect(state.acts).toEqual(['click e11'])
  expect(questions).toEqual(['Delete it?\ndelete the note “Trip” in Notes'])
})
